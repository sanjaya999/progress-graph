package expo.modules.callservice

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/** What the ongoing notification says, and which devices the call may use in the background. */
data class OngoingCall(
  val title: String,
  val video: Boolean,
  /** Epoch ms the talking began; null while it still rings at the other side. */
  val answeredAt: Long?,
  val camera: Boolean,
)

/**
 * Keeps a call alive outside the app: the microphone and camera may stay on, and JS timers keep
 * running because a headless task is held for as long as the call.
 */
class OngoingCallService : HeadlessJsTaskService() {
  private var wakeLock: PowerManager.WakeLock? = null
  private var hasTask = false

  @SuppressLint("WakelockTimeout")
  override fun onCreate() {
    super.onCreate()
    running = this
    // React Native's own lock is shared: another task that ends would take it away.
    wakeLock = getSystemService(PowerManager::class.java)
      .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "progressgraph:call")
      .apply {
        setReferenceCounted(false)
        acquire()
      }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val call = latest
    if (intent?.action == ACTION_HANG_UP) {
      // JS leaves the call and stops this service. If it no longer knows the call, the service still ends.
      val isHeard = CallServiceModule.send("hangUp", null)
      Handler(Looper.getMainLooper()).postDelayed(::end, if (isHeard) HANG_UP_MS else 0L)
      return START_NOT_STICKY
    }
    // Every start must reach the foreground, even one that is about to stop.
    val isForeground = show(call ?: OngoingCall("Call", video = false, answeredAt = null, camera = false))
    if (call == null || !isForeground) {
      end()
      return START_NOT_STICKY
    }
    if (!hasTask) {
      hasTask = true
      super.onStartCommand(intent, flags, startId)
    }
    // A call cannot be picked up again by a new process.
    return START_NOT_STICKY
  }

  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig =
    HeadlessJsTaskConfig("CallKeepAlive", Arguments.createMap(), 0L, true)

  private fun has(permission: String) = ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED

  private fun show(call: OngoingCall): Boolean {
    val notification = build(call)
    val base = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL else 0
    var types = base
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      if (has(Manifest.permission.RECORD_AUDIO)) types = types or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
      if (call.camera && has(Manifest.permission.CAMERA)) types = types or ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA
    }
    // Android refuses the microphone and camera to a service that was not started from the screen.
    return listOf(types, base).distinct().any { type ->
      runCatching { ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, type) }.isSuccess
    }
  }

  private fun build(call: OngoingCall): Notification {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(CHANNEL, "Call in progress", NotificationManager.IMPORTANCE_LOW).apply {
        description = "Shown during a call"
        setShowBadge(false)
      }
      getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }
    val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    val hangUp = PendingIntent.getService(this, 0, Intent(this, OngoingCallService::class.java).setAction(ACTION_HANG_UP), flags)
    val open = PendingIntent.getActivity(this, 0, CallNotification.openApp(this, ACTION_OPEN), flags)
    val other = Person.Builder().setName(call.title.ifBlank { "Call" }).setImportant(true).build()
    return CallNotification.builder(this, CHANNEL)
      .setStyle(NotificationCompat.CallStyle.forOngoingCall(other, hangUp).setIsVideo(call.video))
      .setContentText(if (call.answeredAt == null) "Calling" else if (call.video) "Video call" else "Voice call")
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setContentIntent(open)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setShowWhen(call.answeredAt != null)
      .setUsesChronometer(call.answeredAt != null)
      .apply { call.answeredAt?.let { setWhen(it) } }
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .build()
  }

  private fun end() {
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  override fun onDestroy() {
    if (running === this) running = null
    runCatching { wakeLock?.release() }
    super.onDestroy()
  }

  companion object {
    const val ACTION_OPEN = "expo.modules.callservice.OPEN"
    private const val ACTION_HANG_UP = "expo.modules.callservice.HANG_UP"
    private const val CHANNEL = "call-live"
    private const val NOTIFICATION_ID = 7402
    private const val HANG_UP_MS = 3_000L

    private var running: OngoingCallService? = null
    private var latest: OngoingCall? = null

    /** Must run on the main thread. */
    fun update(context: Context, call: OngoingCall) {
      latest = call
      val service = running
      if (service != null) {
        service.show(call)
      } else {
        runCatching { ContextCompat.startForegroundService(context, Intent(context, OngoingCallService::class.java)) }
      }
    }

    /** Must run on the main thread. */
    fun stop() {
      latest = null
      running?.end()
    }
  }
}
