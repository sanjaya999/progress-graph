package expo.modules.walktracker

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import java.util.Locale
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Foreground service (`foregroundServiceType="location"`) that records GPS points
 * and steps while the screen is off or the app is in the background.
 *
 * - Uses FusedLocationProviderClient when Play Services are available, falling
 *   back to Android's LocationManager otherwise.
 * - Appends every point to disk immediately via WalkStorage so process death
 *   loses nothing.
 * - Detects standing still for auto-pause and handles weak GPS, location off,
 *   approximate-only permission, battery saver, and mid-walk permission loss.
 */
class WalkRecordingService : Service(), SensorEventListener {
  private val handler = Handler(Looper.getMainLooper())
  private var fusedClient: FusedLocationProviderClient? = null
  private var fusedCallback: LocationCallback? = null
  private var locationManager: LocationManager? = null
  private var legacyListener: LocationListener? = null
  private var sensorManager: SensorManager? = null
  private var stepSensor: Sensor? = null

  private var meta: ActiveWalkMeta? = null
  private val points = ArrayList<RawPoint>()
  private var lastAcceptedLoc: Location? = null
  private var lastMovingAtMs: Long = 0L
  private var pauseAnchorLoc: Location? = null
  private var initialStepCounter: Float? = null
  private var lastStepCounter: Float? = null
  private var stepsAtStartOfWalk: Int = 0
  private var lastNotifyMs: Long = 0L

  private val ticker = object : Runnable {
    override fun run() {
      onTick()
      handler.postDelayed(this, 1000L)
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    ensureChannel()
    instance = this
  }

  override fun onDestroy() {
    handler.removeCallbacks(ticker)
    stopLocationUpdates()
    stopStepSensor()
    if (instance === this) instance = null
    super.onDestroy()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_START -> {
        val id = intent.getStringExtra(EXTRA_ID) ?: return START_NOT_STICKY
        val accountId = intent.getStringExtra(EXTRA_ACCOUNT_ID) ?: return START_NOT_STICKY
        val autoPause = intent.getBooleanExtra(EXTRA_AUTO_PAUSE, true)
        val url = intent.getStringExtra(EXTRA_URL) ?: ""
        startWalk(id, accountId, autoPause, url)
      }
      ACTION_PAUSE -> setPaused(manual = true)
      ACTION_RESUME -> setResumed()
      ACTION_AUTO_PAUSE -> {
        val enabled = intent.getBooleanExtra(EXTRA_AUTO_PAUSE, true)
        meta?.let { current ->
          meta = current.copy(autoPauseEnabled = enabled)
          WalkStorage.saveMeta(this, meta!!)
          emitSnapshot()
        }
      }
      ACTION_STOP -> {
        val clear = intent.getBooleanExtra(EXTRA_CLEAR, false)
        stopWalk(clear)
      }
    }
    return START_NOT_STICKY
  }

  private fun startWalk(id: String, accountId: String, autoPause: Boolean, url: String) {
    // Idempotent: if already running this exact walk, just emit the current snapshot.
    val running = meta
    if (running != null && running.id == id && running.accountId == accountId && (fusedCallback != null || legacyListener != null)) {
      emitSnapshot()
      return
    }
    val existing = WalkStorage.readMeta(this, accountId)
    val now = System.currentTimeMillis()
    points.clear()
    if (existing != null && existing.id == id) {
      // Resuming a recovered walk after process death.
      points.addAll(WalkStorage.readPoints(this, accountId))
      meta = existing.copy(
        status = "recording",
        autoPauseEnabled = autoPause,
        notificationUrl = url.ifBlank { existing.notificationUrl },
        lastTickMs = now,
      )
      stepsAtStartOfWalk = existing.steps
      lastAcceptedLoc = points.lastOrNull { !it.paused }?.let { pt ->
        Location("recovered").apply {
          latitude = pt.lat
          longitude = pt.lng
          time = pt.timeMs
        }
      }
    } else {
      WalkStorage.clearActive(this, accountId)
      meta = ActiveWalkMeta(
        id = id,
        accountId = accountId,
        startedAt = now,
        status = "recording",
        autoPauseEnabled = autoPause,
        notificationUrl = url,
        steps = 0,
        distanceM = 0.0,
        movingMs = 0L,
        lastTickMs = now,
        lastAccuracyM = null,
      )
      stepsAtStartOfWalk = 0
      lastAcceptedLoc = null
    }
    lastMovingAtMs = now
    pauseAnchorLoc = null
    initialStepCounter = null
    WalkStorage.saveMeta(this, meta!!)

    val notification = buildNotification(meta!!)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }

    startLocationUpdates()
    startStepSensor()
    handler.removeCallbacks(ticker)
    handler.postDelayed(ticker, 1000L)
    emitSnapshot()
  }

  private fun setPaused(manual: Boolean) {
    val current = meta ?: return
    if (current.status == "paused" && manual) return
    val now = System.currentTimeMillis()
    val nextStatus = if (manual) "paused" else "auto_paused"
    meta = current.copy(status = nextStatus, lastTickMs = now)
    // Mark pause break in the persisted point log so distance never bridges it.
    lastAcceptedLoc?.let { loc ->
      val pausePt = RawPoint(
        lat = loc.latitude,
        lng = loc.longitude,
        timeMs = now,
        altitudeM = if (loc.hasAltitude()) loc.altitude else null,
        accuracyM = if (loc.hasAccuracy()) loc.accuracy else null,
        speedMps = 0f,
        paused = true,
      )
      points.add(pausePt)
      WalkStorage.appendPoint(this, current.accountId, pausePt)
    }
    pauseAnchorLoc = lastAcceptedLoc
    WalkStorage.saveMeta(this, meta!!)
    updateNotification()
    emitSnapshot()
  }

  private fun setResumed() {
    val current = meta ?: return
    if (!hasLocationPermission(this)) {
      meta = current.copy(status = "permission_lost")
      WalkStorage.saveMeta(this, meta!!)
      updateNotification()
      emitSnapshot()
      return
    }
    val now = System.currentTimeMillis()
    meta = current.copy(status = "recording", lastTickMs = now)
    lastMovingAtMs = now
    pauseAnchorLoc = null
    WalkStorage.saveMeta(this, meta!!)
    if (fusedCallback == null && legacyListener == null) {
      startLocationUpdates()
    }
    updateNotification()
    emitSnapshot()
  }

  private fun stopWalk(clearPersisted: Boolean) {
    handler.removeCallbacks(ticker)
    stopLocationUpdates()
    stopStepSensor()
    val current = meta
    if (current != null) {
      if (clearPersisted) {
        WalkStorage.clearActive(this, current.accountId)
      } else {
        WalkStorage.saveMeta(this, current)
      }
    }
    meta = null
    points.clear()
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  private fun onTick() {
    val current = meta ?: return
    val now = System.currentTimeMillis()

    if (!hasLocationPermission(this)) {
      if (current.status != "permission_lost") {
        stopLocationUpdates()
        meta = current.copy(status = "permission_lost", lastTickMs = now)
        WalkStorage.saveMeta(this, meta!!)
        updateNotification()
        emitSnapshot()
      }
      return
    }

    if (current.status == "recording") {
      val dt = (now - current.lastTickMs).coerceIn(0L, 5_000L)
      val next = current.copy(movingMs = current.movingMs + dt, lastTickMs = now)
      meta = next

      // Auto-pause if standing still for >= 20 seconds after walk has started moving.
      if (next.autoPauseEnabled && points.size >= 2 && now - lastMovingAtMs >= AUTO_PAUSE_IDLE_MS) {
        setPaused(manual = false)
        return
      }
      WalkStorage.saveMeta(this, next)
    } else {
      meta = current.copy(lastTickMs = now)
    }

    updateNotification()
    emitSnapshot()
  }

  @SuppressLint("MissingPermission")
  private fun startLocationUpdates() {
    if (!hasLocationPermission(this)) {
      meta = meta?.copy(status = "permission_lost")
      emitSnapshot()
      return
    }
    stopLocationUpdates()

    val playServicesOk =
      GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(this) == ConnectionResult.SUCCESS

    if (playServicesOk) {
      try {
        val client = LocationServices.getFusedLocationProviderClient(this)
        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1500L)
          .setMinUpdateIntervalMillis(1000L)
          .setMinUpdateDistanceMeters(1f)
          .build()
        val cb = object : LocationCallback() {
          override fun onLocationResult(result: LocationResult) {
            for (loc in result.locations) onLocation(loc)
          }
        }
        client.requestLocationUpdates(request, cb, Looper.getMainLooper())
        client.lastLocation.addOnSuccessListener { loc ->
          if (loc != null && points.isEmpty()) onLocation(loc)
        }
        fusedClient = client
        fusedCallback = cb
        return
      } catch (_: Exception) {
        // Fall through to LocationManager.
      }
    }

    try {
      val mgr = getSystemService(Context.LOCATION_SERVICE) as LocationManager
      val listener = object : LocationListener {
        override fun onLocationChanged(location: Location) = onLocation(location)
        @Deprecated("Deprecated in API 29")
        override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
        override fun onProviderEnabled(provider: String) = emitSnapshot()
        override fun onProviderDisabled(provider: String) = emitSnapshot()
      }
      if (mgr.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
        mgr.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1500L, 1f, listener, Looper.getMainLooper())
      }
      if (mgr.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
        mgr.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 3000L, 2f, listener, Looper.getMainLooper())
      }
      locationManager = mgr
      legacyListener = listener
    } catch (_: SecurityException) {
      meta = meta?.copy(status = "permission_lost")
      emitSnapshot()
    }
  }

  private fun stopLocationUpdates() {
    fusedCallback?.let { cb -> fusedClient?.removeLocationUpdates(cb) }
    fusedCallback = null
    fusedClient = null
    legacyListener?.let { l ->
      try { locationManager?.removeUpdates(l) } catch (_: Exception) {}
    }
    legacyListener = null
    locationManager = null
  }

  private fun onLocation(loc: Location) {
    val current = meta ?: return
    val now = System.currentTimeMillis()
    val acc = if (loc.hasAccuracy()) loc.accuracy else null
    val speed = if (loc.hasSpeed()) loc.speed else null

    // Always surface latest accuracy for GPS quality indicator.
    meta = current.copy(lastAccuracyM = acc)

    if (current.status == "paused" || current.status == "permission_lost") {
      emitSnapshot()
      return
    }

    // Drop poor accuracy samples (> 35 m).
    if (acc != null && acc > 35f) {
      emitSnapshot()
      return
    }

    if (current.status == "auto_paused") {
      val anchor = pauseAnchorLoc ?: lastAcceptedLoc
      val distFromAnchor = if (anchor != null) haversineM(anchor.latitude, anchor.longitude, loc.latitude, loc.longitude) else 0.0
      if ((speed != null && speed >= 0.6f) || distFromAnchor >= 8.0) {
        setResumed()
      } else {
        emitSnapshot()
        return
      }
    }

    val prev = lastAcceptedLoc
    val wasPausedBreak = points.lastOrNull()?.paused == true
    var addedDist = 0.0

    if (prev != null && !wasPausedBreak) {
      val dtSec = ((now - prev.time) / 1000.0).coerceAtLeast(0.1)
      val distM = haversineM(prev.latitude, prev.longitude, loc.latitude, loc.longitude)
      val impliedSpeed = distM / dtSec
      // Reject impossible teleportation spikes (> 8.5 m/s).
      if (dtSec <= 120.0 && impliedSpeed > 8.5) {
        emitSnapshot()
        return
      }
      // Reject stationary GPS drift.
      val jitterM = maxOf(3.0, (acc ?: 0f) * 0.45)
      if (distM < jitterM && impliedSpeed < 0.35 && (speed == null || speed < 0.35f)) {
        emitSnapshot()
        return
      }
      addedDist = distM
    }

    val pt = RawPoint(
      lat = loc.latitude,
      lng = loc.longitude,
      timeMs = now,
      altitudeM = if (loc.hasAltitude()) loc.altitude else null,
      accuracyM = acc,
      speedMps = speed,
      paused = false,
    )
    points.add(pt)
    WalkStorage.appendPoint(this, current.accountId, pt)
    lastAcceptedLoc = Location(loc).apply { time = now }
    lastMovingAtMs = now

    val updated = (meta ?: current).copy(
      distanceM = (meta ?: current).distanceM + addedDist,
      lastAccuracyM = acc,
    )
    meta = updated
    WalkStorage.saveMeta(this, updated)
    updateNotification()
    emitSnapshot()
  }

  private fun startStepSensor() {
    if (!hasActivityRecognitionPermission(this)) return
    val mgr = getSystemService(Context.SENSOR_SERVICE) as SensorManager
    val sensor = mgr.getDefaultSensor(Sensor.TYPE_STEP_COUNTER) ?: return
    mgr.registerListener(this, sensor, SensorManager.SENSOR_DELAY_UI)
    sensorManager = mgr
    stepSensor = sensor
  }

  private fun stopStepSensor() {
    sensorManager?.unregisterListener(this)
    sensorManager = null
    stepSensor = null
  }

  override fun onSensorChanged(event: SensorEvent?) {
    if (event?.sensor?.type != Sensor.TYPE_STEP_COUNTER) return
    val value = event.values.firstOrNull() ?: return
    val current = meta ?: return
    // Also update all-day sensor step count.
    WalkStorage.recordHardwareStepTotal(this, current.accountId, value)

    if (initialStepCounter == null) {
      initialStepCounter = value
      lastStepCounter = value
      return
    }
    val prev = lastStepCounter ?: value
    val delta = if (value >= prev) (value - prev).toInt() else value.toInt()
    lastStepCounter = value
    if (current.status == "recording" && delta > 0) {
      val updated = current.copy(steps = current.steps + delta)
      meta = updated
      WalkStorage.saveMeta(this, updated)
    }
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}

  private fun ensureChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    val channel = NotificationChannel(CHANNEL_ID, "Walk recording", NotificationManager.IMPORTANCE_LOW).apply {
      description = "Shows distance and time while recording a walk"
      setShowBadge(false)
    }
    mgr.createNotificationChannel(channel)
  }

  private fun buildNotification(current: ActiveWalkMeta): Notification {
    val km = String.format(Locale.US, "%.2f km", current.distanceM / 1000.0)
    val totalSec = (current.movingMs / 1000L).coerceAtLeast(0L)
    val h = totalSec / 3600
    val m = (totalSec % 3600) / 60
    val s = totalSec % 60
    val clock = if (h > 0) String.format(Locale.US, "%d:%02d:%02d", h, m, s) else String.format(Locale.US, "%02d:%02d", m, s)
    val statusLabel = when (current.status) {
      "paused" -> "Paused"
      "auto_paused" -> "Auto-paused"
      "permission_lost" -> "Location permission needed"
      else -> "Walking"
    }

    val openIntent = if (current.notificationUrl.isNotBlank()) {
      Intent(Intent.ACTION_VIEW, Uri.parse(current.notificationUrl)).apply {
        setPackage(packageName)
        flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
      }
    } else {
      packageManager.getLaunchIntentForPackage(packageName) ?: Intent()
    }
    val openPi = PendingIntent.getActivity(
      this, 100, openIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    val isPaused = current.status == "paused" || current.status == "auto_paused"
    val toggleAction = if (isPaused) WalkActionReceiver.ACTION_RESUME else WalkActionReceiver.ACTION_PAUSE
    val toggleLabel = if (isPaused) "Resume" else "Pause"
    val togglePi = PendingIntent.getBroadcast(
      this, 101, Intent(this, WalkActionReceiver::class.java).setAction(toggleAction),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    val finishPi = PendingIntent.getBroadcast(
      this, 102, Intent(this, WalkActionReceiver::class.java).setAction(WalkActionReceiver.ACTION_FINISH),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    val iconRes = applicationInfo.icon.takeIf { it != 0 } ?: android.R.drawable.ic_menu_mylocation

    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(iconRes)
      .setContentTitle("$statusLabel · $km")
      .setContentText("$clock · ${current.steps} steps")
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setSilent(true)
      .setCategory(NotificationCompat.CATEGORY_WORKOUT)
      .setContentIntent(openPi)
      .addAction(0, toggleLabel, togglePi)
      .addAction(0, "Finish", finishPi)
      .build()
  }

  private fun updateNotification(force: Boolean = false) {
    val current = meta ?: return
    val now = System.currentTimeMillis()
    if (!force && now - lastNotifyMs < 2000L) return
    lastNotifyMs = now
    val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    mgr.notify(NOTIFICATION_ID, buildNotification(current))
  }

  fun currentSnapshot(): Map<String, Any?>? {
    val current = meta ?: return null
    return buildSnapshotMap(this, current, points.toList())
  }

  private fun emitSnapshot() {
    WalkTrackerModule.emitUpdate(currentSnapshot())
  }

  companion object {
    private const val CHANNEL_ID = "walk_recording"
    private const val NOTIFICATION_ID = 4201
    private const val AUTO_PAUSE_IDLE_MS = 20_000L

    private const val ACTION_START = "expo.modules.walktracker.START"
    private const val ACTION_PAUSE = "expo.modules.walktracker.PAUSE"
    private const val ACTION_RESUME = "expo.modules.walktracker.RESUME"
    private const val ACTION_AUTO_PAUSE = "expo.modules.walktracker.AUTO_PAUSE"
    private const val ACTION_STOP = "expo.modules.walktracker.STOP"

    private const val EXTRA_ID = "id"
    private const val EXTRA_ACCOUNT_ID = "accountId"
    private const val EXTRA_AUTO_PAUSE = "autoPause"
    private const val EXTRA_URL = "url"
    private const val EXTRA_CLEAR = "clear"

    @Volatile
    var instance: WalkRecordingService? = null
      private set

    fun start(context: Context, id: String, accountId: String, autoPause: Boolean, url: String) {
      val intent = Intent(context, WalkRecordingService::class.java).apply {
        action = ACTION_START
        putExtra(EXTRA_ID, id)
        putExtra(EXTRA_ACCOUNT_ID, accountId)
        putExtra(EXTRA_AUTO_PAUSE, autoPause)
        putExtra(EXTRA_URL, url)
      }
      ContextCompat.startForegroundService(context, intent)
    }

    fun pause(context: Context) {
      if (instance == null) return
      context.startService(Intent(context, WalkRecordingService::class.java).setAction(ACTION_PAUSE))
    }

    fun resume(context: Context) {
      if (instance == null) return
      context.startService(Intent(context, WalkRecordingService::class.java).setAction(ACTION_RESUME))
    }

    fun setAutoPause(context: Context, enabled: Boolean) {
      if (instance == null) return
      val intent = Intent(context, WalkRecordingService::class.java).apply {
        action = ACTION_AUTO_PAUSE
        putExtra(EXTRA_AUTO_PAUSE, enabled)
      }
      context.startService(intent)
    }

    fun stop(context: Context, clearPersisted: Boolean): Map<String, Any?>? {
      val snapshot = instance?.currentSnapshot()
      if (instance != null) {
        val intent = Intent(context, WalkRecordingService::class.java).apply {
          action = ACTION_STOP
          putExtra(EXTRA_CLEAR, clearPersisted)
        }
        context.startService(intent)
      }
      return snapshot
    }

    fun hasFineLocation(context: Context): Boolean =
      ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED

    fun hasCoarseLocation(context: Context): Boolean =
      ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

    fun hasLocationPermission(context: Context): Boolean = hasFineLocation(context) || hasCoarseLocation(context)

    fun hasActivityRecognitionPermission(context: Context): Boolean =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED
      } else {
        true
      }

    fun isLocationEnabled(context: Context): Boolean {
      val mgr = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
      return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        mgr.isLocationEnabled
      } else {
        mgr.isProviderEnabled(LocationManager.GPS_PROVIDER) || mgr.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
      }
    }

    fun isBatterySaver(context: Context): Boolean {
      val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
      return pm.isPowerSaveMode
    }

    fun buildSnapshotMap(context: Context, meta: ActiveWalkMeta, pts: List<RawPoint>): Map<String, Any?> {
      val now = System.currentTimeMillis()
      val acc = meta.lastAccuracyM
      val gpsQuality = when {
        acc == null -> "none"
        acc <= 20f -> "good"
        else -> "weak"
      }
      return mapOf(
        "id" to meta.id,
        "accountId" to meta.accountId,
        "startedAt" to meta.startedAt.toDouble(),
        "status" to meta.status,
        "autoPauseEnabled" to meta.autoPauseEnabled,
        "steps" to meta.steps,
        "distanceM" to meta.distanceM,
        "movingMs" to meta.movingMs.toDouble(),
        "elapsedMs" to (now - meta.startedAt).coerceAtLeast(meta.movingMs).toDouble(),
        "lastAccuracyM" to acc?.toDouble(),
        "gpsQuality" to gpsQuality,
        "locationEnabled" to isLocationEnabled(context),
        "batterySaver" to isBatterySaver(context),
        "approximateOnly" to (!hasFineLocation(context) && hasCoarseLocation(context)),
        "points" to pts.map { it.toMap() },
      )
    }

    private fun haversineM(lat1: Double, lng1: Double, lat2: Double, lng2: Double): Double {
      val r = 6_371_000.0
      val dLat = Math.toRadians(lat2 - lat1)
      val dLng = Math.toRadians(lng2 - lng1)
      val a = sin(dLat / 2) * sin(dLat / 2) +
        cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) * sin(dLng / 2) * sin(dLng / 2)
      return 2 * r * atan2(sqrt(a), sqrt(1 - a))
    }
  }
}
