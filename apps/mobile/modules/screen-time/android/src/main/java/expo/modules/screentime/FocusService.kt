package expo.modules.screentime

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import java.util.Calendar

/**
 * Runs only while a focus session or the bedtime window is on. With the screen on it
 * reads Android's usage events every 800 ms to see which app is in front and lays the
 * pause card over a paused one; with the screen off it does nothing.
 */
class FocusService : Service() {
  private val handler = Handler(Looper.getMainLooper())
  private lateinit var overlay: FocusOverlay
  private var mode: ShieldMode = ShieldMode.Off
  private var polling = false
  private var lastQuery = 0L
  /** The app in front, from the latest resumed activity; null after the screen went off. */
  private var current: String? = null
  /** Open anyway: app to the time its pass runs out. */
  private val passes = HashMap<String, Long>()
  private val shielded = HashMap<String, Boolean>()
  private val labels = HashMap<String, String>()
  private var added: Set<String> = emptySet()
  private var removed: Set<String> = emptySet()
  private var exempt: Set<String> = emptySet()

  private val poll = object : Runnable {
    override fun run() {
      if (!polling) return
      tick()
      if (polling) handler.postDelayed(this, POLL_MS)
    }
  }

  private val screen = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      if (intent.action == Intent.ACTION_SCREEN_OFF) stopPolling() else startPolling()
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    overlay = FocusOverlay(this, onLeave = ::leave, onPass = ::pass)
    // Launchers, system UI and this app are never paused.
    exempt = (ScreenTimeModule.hiddenPackages(this) + packageName).toSet()
    // System broadcasts only, which need no exported flag.
    registerReceiver(screen, IntentFilter().apply {
      addAction(Intent.ACTION_SCREEN_ON)
      addAction(Intent.ACTION_SCREEN_OFF)
    })
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val now = System.currentTimeMillis()
    mode = FocusShield.mode(this, now)
    // startForegroundService promises startForeground within seconds, even on the way out.
    val foreground = try {
      goForeground(notification(mode))
      true
    } catch (_: IllegalStateException) {
      // A system restart of this service from the background, refused on Android 12+.
      // The next alarm or app launch starts it again through FocusShield.reconcile.
      false
    }
    if (!foreground || mode is ShieldMode.Off) {
      stopSelf()
      return START_NOT_STICKY
    }
    // The app list may have changed.
    added = FocusShield.added(this)
    removed = FocusShield.removed(this)
    shielded.clear()
    if (getSystemService(PowerManager::class.java).isInteractive) startPolling()
    return START_STICKY
  }

  override fun onDestroy() {
    stopPolling()
    overlay.hide()
    runCatching { unregisterReceiver(screen) }
    super.onDestroy()
  }

  private fun goForeground(notification: Notification) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  private fun startPolling() {
    if (polling) return
    polling = true
    handler.post(poll)
  }

  private fun stopPolling() {
    polling = false
    handler.removeCallbacks(poll)
  }

  private fun tick() {
    val now = System.currentTimeMillis()
    val next = FocusShield.mode(this, now)
    if (next is ShieldMode.Off) {
      // Records a session that ran out and stops this service.
      stopPolling()
      FocusShield.reconcile(this, now)
      return
    }
    if (next != mode) {
      mode = next
      getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, notification(next))
    }
    readForeground(now)
    val app = current
    val paused = app != null && app !in exempt && isShielded(app) && (passes[app] ?: 0L) <= now
    if (paused && app != null && Settings.canDrawOverlays(this)) {
      overlay.show(app, label(app), mode, now)
    } else if (overlay.app != null) {
      overlay.hide()
    }
  }

  /**
   * Moves `current` to the app of the latest resumed activity. Each read overlaps the last
   * by a few seconds, so an event written late is still seen; replaying one is harmless.
   */
  private fun readForeground(now: Long) {
    val manager = getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
    val from = if (lastQuery == 0L) now - FIRST_LOOKBACK_MS else lastQuery - OVERLAP_MS
    val events = manager.queryEvents(from, now) ?: return
    val event = UsageEvents.Event()
    while (events.hasNextEvent()) {
      events.getNextEvent(event)
      when (event.eventType) {
        RESUMED -> current = event.packageName
        SCREEN_OFF -> current = null
      }
    }
    lastQuery = now
  }

  private fun isShielded(app: String): Boolean =
    shielded.getOrPut(app) { FocusShield.isShielded(ScreenTimeModule.category(this, app), app, added, removed) }

  private fun label(app: String): String =
    labels.getOrPut(app) {
      try {
        packageManager.getApplicationLabel(packageManager.getApplicationInfo(app, 0)).toString()
      } catch (_: PackageManager.NameNotFoundException) {
        app
      }
    }

  /** Back to work: home screen, card gone. If the app stays in front, the next tick shows the card again. */
  private fun leave() {
    overlay.hide()
    try {
      startActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: ActivityNotFoundException) {
      // No launcher to go to; the card returns on the next tick.
    }
  }

  private fun pass(app: String) {
    passes[app] = System.currentTimeMillis() + PASS_MS
    overlay.hide()
  }

  private fun notification(mode: ShieldMode): Notification {
    val manager = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL, "Focus", NotificationManager.IMPORTANCE_LOW).apply {
          description = "Time left in a focus session or bedtime"
          setSound(null, null)
          enableVibration(false)
          setShowBadge(false)
        },
      )
    }
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(this, CHANNEL)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(this).setPriority(Notification.PRIORITY_LOW)
    }
    // expo-notifications' config plugin writes these from the app config's icon and color.
    val icon = resources.getIdentifier("notification_icon", "drawable", packageName)
    val color = resources.getIdentifier("notification_icon_color", "color", packageName)
    builder.setSmallIcon(if (icon != 0) icon else applicationInfo.icon)
    if (color != 0) builder.setColor(getColor(color))
    builder
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setLocalOnly(true)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setCategory(Notification.CATEGORY_PROGRESS)
    val end = when (mode) {
      is ShieldMode.Focus -> {
        builder.setContentTitle("Focus").setContentText("Distracting apps paused")
        mode.end
      }
      is ShieldMode.Bedtime -> {
        builder.setContentTitle("Bedtime").setContentText("Until ${clock(mode.end)}")
        mode.end
      }
      ShieldMode.Off -> {
        builder.setContentTitle("Focus")
        null
      }
    }
    if (end != null) {
      builder.setShowWhen(true).setUsesChronometer(true).setChronometerCountDown(true).setWhen(end)
      val endIntent = PendingIntent.getBroadcast(
        this,
        1,
        Intent(this, FocusReceiver::class.java).setAction(FocusShield.ACTION_END),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
      )
      builder.addAction(Notification.Action.Builder(null as Icon?, "End", endIntent).build())
    }
    contentIntent()?.let { builder.setContentIntent(it) }
    return builder.build()
  }

  private fun contentIntent(): PendingIntent? {
    val url = FocusShield.url(this)
    val intent = if (url != null) {
      Intent(Intent.ACTION_VIEW, Uri.parse(url)).setPackage(packageName)
    } else {
      packageManager.getLaunchIntentForPackage(packageName)
    } ?: return null
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return PendingIntent.getActivity(this, NOTIFICATION_ID, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }

  /** "6:00 AM", as minuteLabel in src/lib/focus.ts. */
  private fun clock(time: Long): String {
    val calendar = Calendar.getInstance().apply { timeInMillis = time }
    val hour = calendar.get(Calendar.HOUR_OF_DAY)
    val minute = calendar.get(Calendar.MINUTE).toString().padStart(2, '0')
    return "${if (hour % 12 == 0) 12 else hour % 12}:$minute ${if (hour < 12) "AM" else "PM"}"
  }

  companion object {
    private const val NOTIFICATION_ID = 7311
    private const val CHANNEL = "focus-shield"
    private const val POLL_MS = 800L
    private const val OVERLAP_MS = 5_000L
    /** The first read looks back far enough to find an app already open when the shield starts. */
    private const val FIRST_LOOKBACK_MS = 3 * 60 * 60_000L
    private const val PASS_MS = 2 * 60_000L
    /** UsageEvents.Event.ACTIVITY_RESUMED and SCREEN_NON_INTERACTIVE. */
    private const val RESUMED = 1
    private const val SCREEN_OFF = 16
  }
}
