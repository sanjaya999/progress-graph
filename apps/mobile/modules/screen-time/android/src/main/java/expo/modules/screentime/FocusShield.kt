package expo.modules.screentime

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar

/** What the shield does right now. A focus session wins over bedtime. */
sealed class ShieldMode {
  object Off : ShieldMode()

  data class Focus(val start: Long, val end: Long) : ShieldMode()

  data class Bedtime(val end: Long) : ShieldMode()
}

/** A daily window in minutes after local midnight; it may cross midnight. End skips it until `skipUntil`. */
data class BedtimeWindow(val enabled: Boolean, val startMinute: Int, val endMinute: Int, val skipUntil: Long)

/**
 * Focus Shield's state, kept here rather than in JS storage because the service, the
 * notification's End button and the alarms all act with the app closed. Every change
 * ends in `reconcile`, which derives the service and the next alarm from what is stored,
 * so any entry point can run in any order and any number of times.
 */
object FocusShield {
  const val ACTION_ALARM = "expo.modules.screentime.FOCUS_ALARM"
  const val ACTION_END = "expo.modules.screentime.FOCUS_END"

  private const val PREFS = "focus_shield"
  private const val KEY_START = "sessionStart"
  private const val KEY_END = "sessionEnd"
  private const val KEY_HISTORY = "history"
  private const val KEY_ADDED = "added"
  private const val KEY_REMOVED = "removed"
  private const val KEY_BED_ON = "bedtimeOn"
  private const val KEY_BED_START = "bedtimeStart"
  private const val KEY_BED_END = "bedtimeEnd"
  private const val KEY_BED_SKIP = "bedtimeSkipUntil"
  private const val KEY_URL = "url"
  private const val HISTORY_MAX = 1000
  /** When Android refuses to start the service from the background, the alarm tries again this soon. */
  private const val RETRY_MS = 60_000L

  /** Games, video and social, as DISTRACTING_CATEGORIES in src/lib/screenTime.ts. */
  private val DISTRACTING = setOf(0, 2, 4)

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun session(context: Context): ShieldMode.Focus? {
    val prefs = prefs(context)
    val end = prefs.getLong(KEY_END, 0L)
    return if (end > 0) ShieldMode.Focus(prefs.getLong(KEY_START, 0L), end) else null
  }

  fun bedtime(context: Context): BedtimeWindow {
    val prefs = prefs(context)
    return BedtimeWindow(
      enabled = prefs.getBoolean(KEY_BED_ON, false),
      startMinute = prefs.getInt(KEY_BED_START, 23 * 60),
      endMinute = prefs.getInt(KEY_BED_END, 6 * 60),
      skipUntil = prefs.getLong(KEY_BED_SKIP, 0L),
    )
  }

  fun added(context: Context): Set<String> = prefs(context).getStringSet(KEY_ADDED, null)?.toSet() ?: emptySet()

  fun removed(context: Context): Set<String> = prefs(context).getStringSet(KEY_REMOVED, null)?.toSet() ?: emptySet()

  /** Opened when the notification is tapped. */
  fun url(context: Context): String? = prefs(context).getString(KEY_URL, null)

  fun mode(context: Context, now: Long): ShieldMode {
    session(context)?.let { if (it.end > now) return it }
    val bed = bedtime(context)
    if (bed.enabled && bed.skipUntil <= now) windowEnd(bed, now)?.let { return ShieldMode.Bedtime(it) }
    return ShieldMode.Off
  }

  /** Mirrors isShielded in src/lib/focus.ts. */
  fun isShielded(category: Int, app: String, added: Set<String>, removed: Set<String>): Boolean =
    app in added || (category in DISTRACTING && app !in removed)

  fun start(context: Context, durationMs: Long, url: String) {
    val now = System.currentTimeMillis()
    // A session still running is recorded as ended where the new one starts.
    session(context)?.let { if (it.end > now) record(context, it.start, now, it.end - it.start) }
    prefs(context).edit().putLong(KEY_START, now).putLong(KEY_END, now + durationMs).putString(KEY_URL, url).apply()
    reconcile(context, now)
  }

  /** The End button: ends a session early, or skips the rest of tonight's bedtime. */
  fun end(context: Context) {
    val now = System.currentTimeMillis()
    when (val mode = mode(context, now)) {
      is ShieldMode.Focus -> {
        record(context, mode.start, now, mode.end - mode.start)
        prefs(context).edit().remove(KEY_START).remove(KEY_END).apply()
      }
      is ShieldMode.Bedtime -> prefs(context).edit().putLong(KEY_BED_SKIP, mode.end).apply()
      ShieldMode.Off -> Unit
    }
    reconcile(context, now)
  }

  fun setBedtime(context: Context, enabled: Boolean, startMinute: Int, endMinute: Int, url: String) {
    prefs(context).edit()
      .putBoolean(KEY_BED_ON, enabled)
      .putInt(KEY_BED_START, startMinute.coerceIn(0, 24 * 60 - 1))
      .putInt(KEY_BED_END, endMinute.coerceIn(0, 24 * 60 - 1))
      .remove(KEY_BED_SKIP)
      .putString(KEY_URL, url)
      .apply()
    reconcile(context)
  }

  fun setApps(context: Context, added: List<String>, removed: List<String>) {
    prefs(context).edit().putStringSet(KEY_ADDED, added.toSet()).putStringSet(KEY_REMOVED, removed.toSet()).apply()
    reconcile(context)
  }

  fun history(context: Context): List<Map<String, Double>> {
    val array = runCatching { JSONArray(prefs(context).getString(KEY_HISTORY, "[]")) }.getOrElse { JSONArray() }
    return List(array.length()) { index ->
      val item = array.optJSONObject(index) ?: JSONObject()
      mapOf(
        "start" to item.optLong("start").toDouble(),
        "end" to item.optLong("end").toDouble(),
        "plannedMs" to item.optLong("plannedMs").toDouble(),
      )
    }
  }

  /**
   * Records a session that ran out, starts or stops the service to match the mode, and
   * sets one alarm for the next change: the session's end or a bedtime edge.
   */
  fun reconcile(context: Context, now: Long = System.currentTimeMillis()) {
    session(context)?.let {
      if (it.end <= now) {
        record(context, it.start, it.end, it.end - it.start)
        prefs(context).edit().remove(KEY_START).remove(KEY_END).apply()
      }
    }
    val mode = mode(context, now)
    var retry = false
    if (mode is ShieldMode.Off) {
      context.stopService(Intent(context, FocusService::class.java))
    } else {
      retry = !startService(context)
    }
    val next = listOfNotNull(session(context)?.end, nextEdge(bedtime(context), now), if (retry) now + RETRY_MS else null)
      .filter { it > now }
      .minOrNull()
    scheduleAlarm(context, next)
  }

  private fun record(context: Context, start: Long, end: Long, plannedMs: Long) {
    if (end <= start) return
    val array = runCatching { JSONArray(prefs(context).getString(KEY_HISTORY, "[]")) }.getOrElse { JSONArray() }
    array.put(JSONObject().put("start", start).put("end", end).put("plannedMs", plannedMs))
    while (array.length() > HISTORY_MAX) array.remove(0)
    prefs(context).edit().putString(KEY_HISTORY, array.toString()).apply()
  }

  /** False when Android refused: from the background on Android 12+, a start needs an exemption. */
  private fun startService(context: Context): Boolean {
    val intent = Intent(context, FocusService::class.java)
    return try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
      true
    } catch (_: IllegalStateException) {
      // ForegroundServiceStartNotAllowedException is one.
      false
    } catch (_: SecurityException) {
      false
    }
  }

  /** Epoch ms at `minute` after local midnight, `days` from the day of `now`. */
  private fun at(now: Long, days: Int, minute: Int): Long =
    Calendar.getInstance().apply {
      timeInMillis = now
      add(Calendar.DAY_OF_YEAR, days)
      set(Calendar.HOUR_OF_DAY, minute / 60)
      set(Calendar.MINUTE, minute % 60)
      set(Calendar.SECOND, 0)
      set(Calendar.MILLISECOND, 0)
    }.timeInMillis

  /** When the window holding `now` ends, or null outside it. Mirrors inBedtime in src/lib/focus.ts. */
  private fun windowEnd(bed: BedtimeWindow, now: Long): Long? {
    val start = bed.startMinute
    val end = bed.endMinute
    if (start == end) return null
    val calendar = Calendar.getInstance().apply { timeInMillis = now }
    val minute = calendar.get(Calendar.HOUR_OF_DAY) * 60 + calendar.get(Calendar.MINUTE)
    return when {
      start < end -> if (minute in start until end) at(now, 0, end) else null
      minute >= start -> at(now, 1, end)
      minute < end -> at(now, 0, end)
      else -> null
    }
  }

  /** The next start or end of the window after `now`, or null when it is off. */
  private fun nextEdge(bed: BedtimeWindow, now: Long): Long? {
    if (!bed.enabled || bed.startMinute == bed.endMinute) return null
    return (0..1).flatMap { days -> listOf(at(now, days, bed.startMinute), at(now, days, bed.endMinute)) }
      .filter { it > now }
      .minOrNull()
  }

  private fun alarm(context: Context): PendingIntent =
    PendingIntent.getBroadcast(
      context,
      0,
      Intent(context, FocusReceiver::class.java).setAction(ACTION_ALARM),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

  /**
   * Exact, because a bedtime start must catch the phone in doze, and an alarm's broadcast
   * may start the foreground service from the background on Android 12+.
   */
  private fun scheduleAlarm(context: Context, at: Long?) {
    val alarms = context.getSystemService(AlarmManager::class.java)
    val operation = alarm(context)
    if (at == null) {
      alarms.cancel(operation)
      return
    }
    val exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()
    try {
      if (exact) {
        alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, operation)
        return
      }
    } catch (_: SecurityException) {
      // Exact alarms were revoked between the check and the call.
    }
    alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, operation)
  }
}
