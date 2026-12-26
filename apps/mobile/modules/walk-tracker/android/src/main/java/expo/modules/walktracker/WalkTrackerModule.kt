package expo.modules.walktracker

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.lang.ref.WeakReference

class WalkTrackerModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private var pendingHcPromise: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("WalkTracker")

    Events("onWalkUpdate", "onWalkAction")

    OnCreate { current = WeakReference(this@WalkTrackerModule) }

    OnActivityEntersForeground { isForeground = true }

    OnActivityEntersBackground { isForeground = false }

    OnDestroy {
      isForeground = false
      if (current?.get() === this@WalkTrackerModule) current = null
      scope.cancel()
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode == REQUEST_HEALTH_CONNECT) {
        val promise = pendingHcPromise
        pendingHcPromise = null
        if (promise != null) {
          scope.launch {
            val (read, write) = HealthConnectBridge.grantedFlags(context)
            promise.resolve(mapOf("readGranted" to read, "writeGranted" to write))
          }
        }
      }
    }

    AsyncFunction("getPermissionsStatus") { promise: Promise ->
      scope.launch {
        val fine = WalkRecordingService.hasFineLocation(context)
        val coarse = WalkRecordingService.hasCoarseLocation(context)
        val location = when {
          fine -> "fine"
          coarse -> "coarse"
          else -> "none"
        }
        val sm = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
        val hasStepSensor = sm.getDefaultSensor(Sensor.TYPE_STEP_COUNTER) != null
        val hcStatus = HealthConnectBridge.sdkStatus(context)
        val (hcRead, hcWrite) = if (hcStatus == "available") {
          HealthConnectBridge.grantedFlags(context)
        } else {
          false to false
        }
        promise.resolve(
          mapOf(
            "location" to location,
            "activityRecognition" to WalkRecordingService.hasActivityRecognitionPermission(context),
            "locationEnabled" to WalkRecordingService.isLocationEnabled(context),
            "batterySaver" to WalkRecordingService.isBatterySaver(context),
            "backgroundRestricted" to WalkRecordingService.isBackgroundRestricted(context),
            "hasStepSensor" to hasStepSensor,
            "healthConnectStatus" to hcStatus,
            "healthConnectReadGranted" to hcRead,
            "healthConnectWriteGranted" to hcWrite,
          ),
        )
      }
    }

    Function("openLocationSettings") {
      startActivitySafe(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS))
    }

    Function("openAppSettings") {
      startActivitySafe(
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)),
      )
    }

    Function("openHealthConnectSettings") {
      val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        Intent("android.health.connect.action.HEALTH_HOME_SETTINGS")
      } else {
        Intent("androidx.health.ACTION_HEALTH_CONNECT_SETTINGS")
      }
      if (!startActivitySafe(intent)) {
        startActivitySafe(Intent(Settings.ACTION_SETTINGS))
      }
    }

    AsyncFunction("requestHealthConnectPermissions") { includeWrite: Boolean, promise: Promise ->
      val activity: Activity? = appContext.currentActivity
      if (activity == null) {
        promise.resolve(mapOf("readGranted" to false, "writeGranted" to false))
        return@AsyncFunction
      }
      val intent = HealthConnectBridge.createPermissionIntent(context, includeWrite)
      if (intent == null) {
        promise.resolve(mapOf("readGranted" to false, "writeGranted" to false))
        return@AsyncFunction
      }
      pendingHcPromise?.resolve(mapOf("readGranted" to false, "writeGranted" to false))
      pendingHcPromise = promise
      try {
        @Suppress("DEPRECATION")
        activity.startActivityForResult(intent, REQUEST_HEALTH_CONNECT)
      } catch (_: Exception) {
        pendingHcPromise = null
        promise.resolve(mapOf("readGranted" to false, "writeGranted" to false))
      }
    }

    AsyncFunction("startRecording") { options: Map<String, Any?>, promise: Promise ->
      val id = options["id"] as? String ?: ""
      val accountId = options["accountId"] as? String ?: ""
      val autoPause = options["autoPauseEnabled"] as? Boolean ?: true
      val url = options["notificationUrl"] as? String ?: ""
      if (id.isBlank() || accountId.isBlank() || !WalkRecordingService.hasLocationPermission(context)) {
        promise.resolve(false)
        return@AsyncFunction
      }
      WalkRecordingService.start(context, id, accountId, autoPause, url)
      promise.resolve(true)
    }

    Function("pauseRecording") {
      WalkRecordingService.pause(context)
    }

    Function("resumeRecording") {
      WalkRecordingService.resume(context)
    }

    Function("setAutoPause") { enabled: Boolean ->
      WalkRecordingService.setAutoPause(context, enabled)
    }

    Function("setForeground") { active: Boolean ->
      isForeground = active
    }

    Function("stopRecording") { clearPersisted: Boolean ->
      WalkRecordingService.stop(context, clearPersisted)
    }

    Function("getActiveWalk") { accountId: String ->
      val running = WalkRecordingService.instance?.currentSnapshot()
      if (running != null && running["accountId"] == accountId) {
        running
      } else {
        val meta = WalkStorage.readMeta(context, accountId) ?: return@Function null
        val pts = WalkStorage.readPoints(context, accountId)
        WalkRecordingService.buildSnapshotMap(context, meta, pts)
      }
    }

    Function("getActiveWalkDelta") { accountId: String, fromIndex: Int ->
      val svc = WalkRecordingService.instance ?: return@Function null
      val delta = svc.currentDelta(fromIndex) ?: return@Function null
      if (delta["accountId"] == accountId) delta else null
    }

    Function("discardActiveWalk") { accountId: String ->
      val running = WalkRecordingService.instance?.currentSnapshot()
      if (running != null && running["accountId"] == accountId) {
        WalkRecordingService.stop(context, true)
      }
      WalkStorage.clearActive(context, accountId)
    }

    AsyncFunction("syncSensorSteps") { accountId: String, promise: Promise ->
      if (!WalkRecordingService.hasActivityRecognitionPermission(context)) {
        promise.resolve(WalkStorage.readSensorDailySteps(context, accountId))
        return@AsyncFunction
      }
      val sm = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
      val sensor = sm.getDefaultSensor(Sensor.TYPE_STEP_COUNTER)
      if (sensor == null) {
        promise.resolve(WalkStorage.readSensorDailySteps(context, accountId))
        return@AsyncFunction
      }
      var settled = false
      val listener = object : SensorEventListener {
        override fun onSensorChanged(event: SensorEvent?) {
          if (settled) return
          settled = true
          sm.unregisterListener(this)
          val value = event?.values?.firstOrNull()
          val map = if (value != null) {
            WalkStorage.recordHardwareStepTotal(context, accountId, value)
          } else {
            WalkStorage.readSensorDailySteps(context, accountId)
          }
          promise.resolve(map)
        }
        override fun onAccuracyChanged(s: Sensor?, accuracy: Int) {}
      }
      sm.registerListener(listener, sensor, SensorManager.SENSOR_DELAY_NORMAL)
      // Timeout after 1.5s if no sensor event fires (e.g. emulator without step sensor ticks).
      android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
        if (!settled) {
          settled = true
          sm.unregisterListener(listener)
          promise.resolve(WalkStorage.readSensorDailySteps(context, accountId))
        }
      }, 1500L)
    }

    Function("getSensorDailySteps") { accountId: String ->
      WalkStorage.readSensorDailySteps(context, accountId)
    }

    AsyncFunction("readHealthConnectDays") { days: Int, promise: Promise ->
      scope.launch {
        try {
          promise.resolve(HealthConnectBridge.readDays(context, days.coerceIn(1, 30)))
        } catch (_: Exception) {
          promise.resolve(emptyList<Map<String, Any>>())
        }
      }
    }

    AsyncFunction("readHealthConnectWalks") { days: Int, promise: Promise ->
      scope.launch {
        try {
          promise.resolve(HealthConnectBridge.readWalks(context, days.coerceIn(1, 30)))
        } catch (_: Exception) {
          promise.resolve(emptyList<Map<String, Any?>>())
        }
      }
    }

    AsyncFunction("writeWalkToHealthConnect") { walk: Map<String, Any?>, promise: Promise ->
      scope.launch {
        try {
          promise.resolve(HealthConnectBridge.writeWalk(context, walk))
        } catch (_: Exception) {
          promise.resolve(false)
        }
      }
    }

    AsyncFunction("renderShareCard") { options: Map<String, Any?>, promise: Promise ->
      scope.launch {
        try {
          promise.resolve(WalkShareCard.render(context, options))
        } catch (e: Exception) {
          promise.reject("SHARE_CARD_ERROR", e.message ?: "Could not render share card", e)
        }
      }
    }
  }

  private fun startActivitySafe(intent: Intent): Boolean =
    try {
      context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      true
    } catch (_: ActivityNotFoundException) {
      false
    }

  companion object {
    private const val REQUEST_HEALTH_CONNECT = 42071
    private var current: WeakReference<WalkTrackerModule>? = null

    @Volatile
    var isForeground: Boolean = false

    fun emitUpdate(delta: Map<String, Any?>?) {
      if (!isForeground) return
      current?.get()?.sendEvent("onWalkUpdate", mapOf("delta" to delta))
    }

    fun emitAction(action: String) {
      current?.get()?.sendEvent("onWalkAction", mapOf("action" to action))
    }
  }
}
