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

/** A rest countdown. `endsAt` in the past means it ran out or was skipped. */
data class LiveRest(
  val setKey: String,
  val endsAt: Long,
  val text: String,
  val alertTitle: String,
  val alertText: String,
)

/** What JS last sent, with any +15 s or Skip from the notification applied. */
data class LiveWorkout(
  val title: String,
  val startedAt: Long,
  val summary: String,
  val url: String,
  val rest: LiveRest?,
) {
  fun resting(now: Long = System.currentTimeMillis()) = rest != null && rest.endsAt > now

  fun toJson(): JSONObject = JSONObject()
    .put("title", title)
    .put("startedAt", startedAt)
    .put("summary", summary)
    .put("url", url)
    .put(
      "rest",
      rest?.let {
        JSONObject()
          .put("setKey", it.setKey)
          .put("endsAt", it.endsAt)
          .put("text", it.text)
          .put("alertTitle", it.alertTitle)
          .put("alertText", it.alertText)
      } ?: JSONObject.NULL,
    )

  fun toMap(): Map<String, Any?> = mapOf(
    "title" to title,
    "startedAt" to startedAt.toDouble(),
    "summary" to summary,
    "url" to url,
    "rest" to rest?.let {
      mapOf(
        "setKey" to it.setKey,
        "endsAt" to it.endsAt.toDouble(),
        "text" to it.text,
        "alertTitle" to it.alertTitle,
        "alertText" to it.alertText,
      )
    },
  )

  companion object {
    fun fromJson(json: JSONObject) = LiveWorkout(
      title = json.optString("title"),
      startedAt = json.optLong("startedAt"),
      summary = json.optString("summary"),
      url = json.optString("url"),
      rest = json.optJSONObject("rest")?.let {
        LiveRest(
          setKey = it.optString("setKey"),
          endsAt = it.optLong("endsAt"),
          text = it.optString("text"),
          alertTitle = it.optString("alertTitle"),
          alertText = it.optString("alertText"),
        )
      },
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
  const val ACTION_ADD = "expo.modules.workoutlive.ADD_15"
  const val ACTION_SKIP = "expo.modules.workoutlive.SKIP"
  const val ACTION_REST_OVER = "expo.modules.workoutlive.REST_OVER"
  const val STEP_MS = 15_000L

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

  /** The alarm fired: alert once, then show the elapsed time again. */
  fun restOver(context: Context) {
    val state = read(context) ?: return
    val rest = state.rest ?: return
    val now = System.currentTimeMillis()
    // The rest moved after this alarm was set: redraw, which sets the right one.
    if (rest.endsAt > now + 1_000) {
      apply(context, state)
      return
    }
    val manager = context.getSystemService(NotificationManager::class.java)
    if (manager.areNotificationsEnabled()) {
      ensureChannels(manager)
      manager.notify(ALERT_ID, buildAlert(context, state, rest))
    }
    apply(context, state)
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
      .setShowWhen(true)
      .setUsesChronometer(true)
      // Live Updates (Android 16) promote ongoing, titled, uncolorized notifications without custom views.
      .addExtras(Bundle().apply { putBoolean(EXTRA_REQUEST_PROMOTED_ONGOING, true) })
    if (rest != null && state.resting()) {
      builder
        .setContentTitle("Rest")
        .setContentText(rest.text)
        .setWhen(rest.endsAt)
        .setChronometerCountDown(true)
        .addAction(action(context, ACTION_ADD, "+15 s"))
        .addAction(action(context, ACTION_SKIP, "Skip"))
    } else {
      builder
        .setContentTitle(state.title)
        .setContentText(state.summary)
        .setWhen(state.startedAt)
        .setChronometerCountDown(false)
    }
    @Suppress("DEPRECATION")
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) builder.setPriority(Notification.PRIORITY_LOW)
    return builder.build()
  }

  private fun buildAlert(context: Context, state: LiveWorkout, rest: LiveRest): Notification {
    val builder = builder(context, ALERT_CHANNEL)
      .setContentTitle(rest.alertTitle)
      .setContentText(rest.alertText)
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
    val requestCode = if (action == ACTION_ADD) 1 else 2
    return Notification.Action.Builder(null as Icon?, label, broadcast(context, action, requestCode)).build()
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
