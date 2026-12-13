package expo.modules.workoutlive

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import org.json.JSONObject

/** A rest countdown. `endsAt` in the past means it ran out or was stopped. */
data class LiveRest(
  val setKey: String,
  /** A later start is a newer rest, which is how JS tells Rest and Reset from its own copy. */
  val startedAt: Long,
  val endsAt: Long,
) {
  fun toMap(): Map<String, Any?> = mapOf(
    "setKey" to setKey,
    "startedAt" to startedAt.toDouble(),
    "endsAt" to endsAt.toDouble(),
  )

  companion object {
    fun fromJson(json: JSONObject) = LiveRest(
      setKey = json.optString("setKey"),
      startedAt = json.optLong("startedAt"),
      endsAt = json.optLong("endsAt"),
    )
  }
}

/** The set after the rest: shown while resting and in the rest-over alert. */
data class LiveNext(val text: String, val alertTitle: String, val alertText: String) {
  fun toMap(): Map<String, Any?> = mapOf("text" to text, "alertTitle" to alertTitle, "alertText" to alertText)

  companion object {
    fun fromJson(json: JSONObject?) = LiveNext(
      text = json?.optString("text").orEmpty(),
      alertTitle = json?.optString("alertTitle").orEmpty(),
      alertText = json?.optString("alertText").orEmpty(),
    )
  }
}

/** What JS last sent, with any Rest, Stop, Reset or +15 s from the notification applied. */
data class LiveWorkout(
  val title: String,
  /** Null until the first set or rest: no clock shows. */
  val startedAt: Long?,
  val summary: String,
  /** One line per exercise for the expanded notification. */
  val lines: List<String>,
  val url: String,
  /** The length of a rest that Rest or Reset starts. */
  val restMs: Long,
  /** Whether the chime plays when a rest ends. */
  val restSound: Boolean,
  val next: LiveNext,
  val rest: LiveRest?,
) {
  fun resting(now: Long = System.currentTimeMillis()) = rest != null && rest.endsAt > now

  /** 90 s when JS sent none. */
  val restLength: Long get() = if (restMs > 0) restMs else 90_000L

  fun toMap(): Map<String, Any?> = mapOf(
    "title" to title,
    "startedAt" to startedAt?.toDouble(),
    "summary" to summary,
    "lines" to lines,
    "url" to url,
    "restMs" to restMs.toDouble(),
    "restSound" to restSound,
    "next" to next.toMap(),
    "rest" to rest?.toMap(),
  )

  /** JSONObject(Map) stores nulls as JSONObject.NULL, which `fromJson` reads back as null. */
  fun toJson(): JSONObject = JSONObject(toMap())

  companion object {
    fun fromJson(json: JSONObject) = LiveWorkout(
      title = json.optString("title"),
      startedAt = if (json.isNull("startedAt")) null else json.optLong("startedAt"),
      summary = json.optString("summary"),
      lines = json.optJSONArray("lines")?.let { array -> List(array.length()) { array.optString(it) } }.orEmpty(),
      url = json.optString("url"),
      restMs = json.optLong("restMs"),
      // States stored by builds before the chime have no key: on.
      restSound = json.optBoolean("restSound", true),
      next = LiveNext.fromJson(json.optJSONObject("next")),
      rest = json.optJSONObject("rest")?.let(LiveRest::fromJson),
    )
  }
}

/**
 * The ongoing workout notification and its end-of-rest alarm. Every change goes
 * through `apply`, which stores the state and redraws from it, so the app, the
 * notification buttons and the alarm can each run in any order.
 *
 * No foreground service: the system draws the chronometer, the buttons and the
 * alarm start this process on demand, and nothing here runs between them.
 */
object WorkoutLive {
  const val ACTION_REST = "expo.modules.workoutlive.REST"
  const val ACTION_STOP = "expo.modules.workoutlive.STOP"
  const val ACTION_RESET = "expo.modules.workoutlive.RESET"
  const val ACTION_ADD = "expo.modules.workoutlive.ADD_15"
  const val ACTION_END = "expo.modules.workoutlive.END"
  const val ACTION_REST_OVER = "expo.modules.workoutlive.REST_OVER"
  private const val STEP_MS = 15_000L
  /** Auto-clear an abandoned ongoing notification after 2 hours even if the app process was killed. */
  private const val LIVE_TIMEOUT_MS = 2 * 60 * 60_000L
  /** The set key of a rest the Rest button started, which belongs to no set. */
  private const val NOTIFICATION_REST = "notification"

  private const val LIVE_CHANNEL = "workout-live"
  private const val ALERT_CHANNEL = "workout-rest"
  private const val LIVE_ID = 7301
  private const val ALERT_ID = 7302
  private const val PREFS = "expo.modules.workoutlive"
  private const val KEY_STATE = "state"
  /** Notification.EXTRA_REQUEST_PROMOTED_ONGOING, which compileSdk 35 does not have yet. */
  private const val EXTRA_REQUEST_PROMOTED_ONGOING = "android.requestPromotedOngoing"

  fun read(context: Context): LiveWorkout? =
    prefs(context).getString(KEY_STATE, null)?.let {
      runCatching { LiveWorkout.fromJson(JSONObject(it)) }.getOrNull()
    }

  /** Stores the state and brings the notification and alarm in line with it. Null removes both. Returns whether it shows. */
  fun apply(context: Context, state: LiveWorkout?): Boolean {
    val manager = context.getSystemService(NotificationManager::class.java)
    if (state == null) {
      prefs(context).edit().remove(KEY_STATE).apply()
      cancelAlarm(context)
      manager.cancel(LIVE_ID)
      manager.cancel(ALERT_ID)
      return false
    }
    prefs(context).edit().putString(KEY_STATE, state.toJson().toString()).apply()
    val rest = state.rest
    if (rest != null && state.resting()) {
      scheduleAlarm(context, rest.endsAt)
      // A new rest replaces the last one's alert.
      manager.cancel(ALERT_ID)
    } else {
      cancelAlarm(context)
    }
    if (!manager.areNotificationsEnabled()) return false
    ensureChannels(manager)
    manager.notify(LIVE_ID, buildLive(context, state))
    return true
  }

  /**
   * What a notification button does to the state, or null when it no longer
   * applies, e.g. Stop pressed on a rest that already ran out. Stop keeps the
   * rest with an end in the past, so JS can tell which rest it was.
   */
  fun press(state: LiveWorkout, action: String?, now: Long): LiveWorkout? {
    val rest = state.rest
    if (action == ACTION_REST) {
      if (state.resting(now)) return null
      return state.copy(
        startedAt = state.startedAt ?: now,
        rest = LiveRest(setKey = NOTIFICATION_REST, startedAt = now, endsAt = now + state.restLength),
      )
    }
    if (rest == null || !state.resting(now)) return null
    val next = when (action) {
      ACTION_STOP -> rest.copy(endsAt = now)
      ACTION_RESET -> rest.copy(startedAt = now, endsAt = now + state.restLength)
      ACTION_ADD -> rest.copy(endsAt = rest.endsAt + STEP_MS)
      else -> return null
    }
    return state.copy(rest = next)
  }

  /** The alarm fired: alert and chime once, then show the elapsed time again. Calls `done` when the chime has finished. */
  fun restOver(context: Context, done: () -> Unit) {
    val state = read(context)
    val rest = state?.rest
    if (state == null || rest == null) {
      done()
      return
    }
    val now = System.currentTimeMillis()
    // The rest moved after this alarm was set: redraw, which sets the right one.
    if (rest.endsAt > now + 1_000) {
      apply(context, state)
      done()
      return
    }
    val manager = context.getSystemService(NotificationManager::class.java)
    if (manager.areNotificationsEnabled()) {
      ensureChannels(manager)
      manager.notify(ALERT_ID, buildAlert(context, state))
    }
    apply(context, state)
    if (state.restSound) RestChime.play(context, done) else done()
  }

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun ensureChannels(manager: NotificationManager) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val live = NotificationChannel(LIVE_CHANNEL, "Workout in progress", NotificationManager.IMPORTANCE_LOW).apply {
      description = "Workout time and rest countdown while you log a workout"
      setSound(null, null)
      enableVibration(false)
      setShowBadge(false)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    }
    val alert = NotificationChannel(ALERT_CHANNEL, "Rest over", NotificationManager.IMPORTANCE_HIGH).apply {
      description = "Sound and vibration when a rest between sets ends"
      setSound(
        RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_NOTIFICATION)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build(),
      )
      enableVibration(true)
      vibrationPattern = longArrayOf(0, 250, 150, 250)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    }
    manager.createNotificationChannels(listOf(live, alert))
  }

  private fun buildLive(context: Context, state: LiveWorkout): Notification {
    val rest = state.rest
    val builder = builder(context, LIVE_CHANNEL)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setLocalOnly(true)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setCategory(Notification.CATEGORY_PROGRESS)
      .setContentIntent(open(context, state.url))
      // Live Updates (Android 16) promote ongoing, titled, uncolorized notifications without custom views.
      // The status-bar chip and HyperOS's island then show the chronometer as m:ss.
      .addExtras(Bundle().apply { putBoolean(EXTRA_REQUEST_PROMOTED_ONGOING, true) })
    val text: String
    if (rest != null && state.resting()) {
      text = state.next.text
      builder
        .setContentTitle("Rest")
        .setShowWhen(true)
        .setUsesChronometer(true)
        .setWhen(rest.endsAt)
        .setChronometerCountDown(true)
        .addAction(action(context, ACTION_STOP, "Stop"))
        .addAction(action(context, ACTION_RESET, "Reset"))
        .addAction(action(context, ACTION_ADD, "+15 s"))
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val remaining = (rest.endsAt - System.currentTimeMillis()).coerceAtLeast(0L)
        builder.setTimeoutAfter(remaining + LIVE_TIMEOUT_MS)
      }
    } else {
      text = state.summary
      val startedAt = state.startedAt
      builder
        .setContentTitle(state.title)
        .setShowWhen(startedAt != null)
        .setUsesChronometer(startedAt != null)
        .setChronometerCountDown(false)
        .addAction(action(context, ACTION_REST, "Rest ${clock(state.restLength)}"))
        .addAction(action(context, ACTION_END, "End workout"))
      if (startedAt != null) builder.setWhen(startedAt)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        builder.setTimeoutAfter(LIVE_TIMEOUT_MS)
      }
    }
    builder.setContentText(text)
    // BigTextStyle keeps the notification promotable; the expanded view lists the exercises under the text.
    if (state.lines.isNotEmpty()) {
      builder.setStyle(Notification.BigTextStyle().bigText((listOf(text) + state.lines).joinToString("\n")))
    }
    @Suppress("DEPRECATION")
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) builder.setPriority(Notification.PRIORITY_LOW)
    return builder.build()
  }

  private fun buildAlert(context: Context, state: LiveWorkout): Notification {
    val builder = builder(context, ALERT_CHANNEL)
      .setContentTitle(state.next.alertTitle.ifEmpty { "Rest over" })
      .setContentText(state.next.alertText)
      .setCategory(Notification.CATEGORY_REMINDER)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setContentIntent(open(context, state.url))
      .setAutoCancel(true)
      .setLocalOnly(true)
    // Gone once the next set is likely under way.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) builder.setTimeoutAfter(60_000)
    @Suppress("DEPRECATION")
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      builder.setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL)
    }
    return builder.build()
  }

  private fun builder(context: Context, channel: String): Notification.Builder {
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(context, channel)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(context)
    }
    val resources = context.resources
    // expo-notifications' config plugin writes these from the app config's icon and color.
    val icon = resources.getIdentifier("notification_icon", "drawable", context.packageName)
    val color = resources.getIdentifier("notification_icon_color", "color", context.packageName)
    builder.setSmallIcon(if (icon != 0) icon else context.applicationInfo.icon)
    if (color != 0) builder.setColor(context.getColor(color))
    return builder
  }

  private fun open(context: Context, url: String): PendingIntent {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
      .setPackage(context.packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }

  private fun broadcast(context: Context, action: String, requestCode: Int): PendingIntent =
    PendingIntent.getBroadcast(
      context,
      requestCode,
      Intent(context, WorkoutLiveReceiver::class.java).setAction(action),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

  private fun action(context: Context, action: String, label: String): Notification.Action {
    val requestCode = when (action) {
      ACTION_ADD -> 1
      ACTION_STOP -> 2
      ACTION_REST -> 4
      ACTION_END -> 6
      else -> 5
    }
    return Notification.Action.Builder(null as Icon?, label, broadcast(context, action, requestCode)).build()
  }

  /** "1:30", as the in-app rest presets read. */
  private fun clock(ms: Long): String {
    val seconds = ms / 1000
    return "${seconds / 60}:${(seconds % 60).toString().padStart(2, '0')}"
  }

  private fun scheduleAlarm(context: Context, at: Long) {
    val alarms = context.getSystemService(AlarmManager::class.java)
    val operation = broadcast(context, ACTION_REST_OVER, 3)
    val exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()
    try {
      if (exact) {
        alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, operation)
        return
      }
    } catch (_: SecurityException) {
      // The user revoked exact alarms between the check and the call.
    }
    // Without exact alarms Android may deliver this late, while the countdown itself stays exact.
    alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, operation)
  }

  private fun cancelAlarm(context: Context) {
    context.getSystemService(AlarmManager::class.java).cancel(broadcast(context, ACTION_REST_OVER, 3))
  }
}
