package expo.modules.screentime

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.Calendar
import java.util.concurrent.TimeUnit

/**
 * The daily limit. It lives here, not in JS storage, because a WorkManager job checks it
 * every 15 minutes with the app closed and posts "15 minutes left" and "Over your limit"
 * once each per day.
 */
object ScreenTimeLimit {
  private const val PREFS = "screen_time"
  private const val KEY_LIMIT = "limitMs"
  private const val KEY_URL = "url"
  private const val KEY_SCOPE = "scope"
  private const val KEY_DAY = "notifiedDay"
  private const val KEY_STAGE = "notifiedStage"
  private const val WORK = "screen-time-limit"
  private const val CHANNEL = "screen-time-limit"
  // 7301 is the workout notification, 7311 Focus Shield.
  private const val NOTIFICATION_ID = 7321
  private const val WARN_MS = 15 * 60_000L

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun limit(context: Context): Long? = prefs(context).getLong(KEY_LIMIT, 0L).takeIf { it > 0 }

  /** "all", or "distracting" to count only games, video and social apps. */
  fun scope(context: Context): String = prefs(context).getString(KEY_SCOPE, "all") ?: "all"

  /** Null removes the limit and stops the job. A new limit may alert again today. */
  fun set(context: Context, limitMs: Long?, url: String, scope: String) {
    prefs(context).edit().apply {
      if (limitMs == null) remove(KEY_LIMIT) else putLong(KEY_LIMIT, limitMs)
      putString(KEY_URL, url)
      putString(KEY_SCOPE, scope)
      remove(KEY_DAY)
      remove(KEY_STAGE)
    }.apply()
    val work = WorkManager.getInstance(context)
    if (limitMs == null) {
      work.cancelUniqueWork(WORK)
    } else {
      work.enqueueUniquePeriodicWork(
        WORK,
        ExistingPeriodicWorkPolicy.KEEP,
        PeriodicWorkRequestBuilder<ScreenTimeWorker>(15, TimeUnit.MINUTES).build(),
      )
      check(context)
    }
  }

  fun check(context: Context) {
    val limit = limit(context) ?: return
    if (!ScreenTimeModule.hasAccess(context)) return
    val now = System.currentTimeMillis()
    val dayStart = Calendar.getInstance().apply {
      set(Calendar.HOUR_OF_DAY, 0)
      set(Calendar.MINUTE, 0)
      set(Calendar.SECOND, 0)
      set(Calendar.MILLISECOND, 0)
    }.timeInMillis
    val used = usedMs(context, dayStart, now, scope(context) == "distracting")
    val stage = when {
      used >= limit -> 2
      limit - used <= WARN_MS -> 1
      else -> 0
    }
    val prefs = prefs(context)
    val notified = if (prefs.getLong(KEY_DAY, 0L) == dayStart) prefs.getInt(KEY_STAGE, 0) else 0
    if (stage <= notified) return
    prefs.edit().putLong(KEY_DAY, dayStart).putInt(KEY_STAGE, stage).apply()
    notify(context, stage, used, limit, prefs.getString(KEY_URL, null))
  }

  /**
   * The same pairing as buildUsage in src/lib/screenTime.ts, kept in step with it: one app owns
   * the screen from its first resumed activity until its last pauses, another app resumes or the
   * screen goes off. Visits within 2 s of the same app merge; shorter than 1 s are dropped.
   */
  private fun usedMs(context: Context, dayStart: Long, now: Long, distractingOnly: Boolean): Long {
    val manager = context.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
    val hidden = ScreenTimeModule.hiddenPackages(context).toSet()
    val counted = HashMap<String, Boolean>()
    fun counts(name: String) = !distractingOnly || counted.getOrPut(name) { ScreenTimeModule.category(context, name) in DISTRACTING }
    val events = manager.queryEvents(dayStart - LOOKBACK_MS, now)
    val event = UsageEvents.Event()
    val visits = ArrayList<LongArray>()
    val apps = ArrayList<String>()
    var app: String? = null
    var start = 0L
    val activities = HashSet<String>()

    fun push(name: String, from: Long, to: Long) {
      if (name in hidden || to <= from) return
      val last = visits.lastIndex
      if (last >= 0 && apps[last] == name && from - visits[last][1] <= 2_000) {
        visits[last][1] = maxOf(visits[last][1], to)
      } else {
        visits.add(longArrayOf(from, to))
        apps.add(name)
      }
    }
    fun close(time: Long) {
      app?.let { push(it, start, time) }
      app = null
      activities.clear()
    }

    while (events.hasNextEvent()) {
      events.getNextEvent(event)
      val time = event.timeStamp
      val name = event.packageName ?: ""
      val activity = event.className ?: ""
      when (event.eventType) {
        1 -> {
          if (app != null && app != name) close(time)
          if (app == null) {
            app = name
            start = time
          }
          activities.add(activity)
        }
        2, 23 -> if (app == name) {
          activities.remove(activity)
          if (activities.isEmpty()) close(time)
        }
        16, 26 -> close(time)
        27 -> {
          app = null
          activities.clear()
        }
      }
    }
    close(now)

    return visits.indices
      .filter { visits[it][1] - visits[it][0] >= 1_000 && counts(apps[it]) }
      .sumOf { maxOf(0L, minOf(visits[it][1], now) - maxOf(visits[it][0], dayStart)) }
  }

  private fun notify(context: Context, stage: Int, used: Long, limit: Long, url: String?) {
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (!manager.areNotificationsEnabled()) return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL, "Screen time limit", NotificationManager.IMPORTANCE_DEFAULT).apply {
          description = "When you are close to or over your daily screen time limit"
        },
      )
    }
    val title = if (stage == 2) "Over your daily limit" else "15 minutes left today"
    val what = if (scope(context) == "distracting") "on social, video and games" else "on your phone"
    val text =
      if (stage == 2) {
        "${duration(used)} $what today. Your limit is ${duration(limit)}."
      } else {
        "You've used ${duration(used)} of your ${duration(limit)} limit."
      }
    val builder =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Notification.Builder(context, CHANNEL)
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
    builder.setContentTitle(title).setContentText(text).setAutoCancel(true)
    val intent =
      if (url != null) {
        Intent(Intent.ACTION_VIEW, Uri.parse(url)).setPackage(context.packageName)
      } else {
        context.packageManager.getLaunchIntentForPackage(context.packageName)
      }
    if (intent != null) {
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      builder.setContentIntent(
        PendingIntent.getActivity(context, NOTIFICATION_ID, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE),
      )
    }
    manager.notify(NOTIFICATION_ID, builder.build())
  }

  /** "2h 3m" or "45m", as formatDuration in src/lib/screenTime.ts. */
  private fun duration(ms: Long): String {
    val minutes = Math.round(ms / 60_000.0)
    val hours = minutes / 60
    return if (hours > 0) "${hours}h ${minutes % 60}m" else "${minutes}m"
  }

  private const val LOOKBACK_MS = 6 * 60 * 60 * 1000L

  /** Games, video and social, as DISTRACTING_CATEGORIES in src/lib/screenTime.ts. */
  private val DISTRACTING = setOf(0, 2, 4)
}

class ScreenTimeWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
  override fun doWork(): Result {
    ScreenTimeLimit.check(applicationContext)
    return Result.success()
  }
}
