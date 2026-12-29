package expo.modules.walktracker

import android.content.Context
import android.os.SystemClock
import org.json.JSONObject
import java.io.BufferedReader
import java.io.File
import java.io.FileOutputStream
import java.io.FileReader
import java.io.RandomAccessFile
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import kotlin.math.floor

data class RawPoint(
  val lat: Double,
  val lng: Double,
  val timeMs: Long,
  val altitudeM: Double?,
  val accuracyM: Float?,
  val speedMps: Float?,
  val paused: Boolean,
) {
  fun toJson(): JSONObject = JSONObject().apply {
    put("lat", lat)
    put("lng", lng)
    put("timeMs", timeMs)
    if (altitudeM != null && altitudeM.isFinite()) put("altitudeM", altitudeM)
    if (accuracyM != null && accuracyM.isFinite()) put("accuracyM", accuracyM.toDouble())
    if (speedMps != null && speedMps.isFinite()) put("speedMps", speedMps.toDouble())
    if (paused) put("paused", true)
  }

  fun toMap(): Map<String, Any?> = mapOf(
    "lat" to lat,
    "lng" to lng,
    "timeMs" to timeMs.toDouble(),
    "altitudeM" to altitudeM,
    "accuracyM" to accuracyM?.toDouble(),
    "speedMps" to speedMps?.toDouble(),
    "paused" to paused,
  )

  companion object {
    fun fromJson(obj: JSONObject): RawPoint = RawPoint(
      lat = obj.getDouble("lat"),
      lng = obj.getDouble("lng"),
      timeMs = obj.getLong("timeMs"),
      altitudeM = if (obj.has("altitudeM") && !obj.isNull("altitudeM")) obj.getDouble("altitudeM") else null,
      accuracyM = if (obj.has("accuracyM") && !obj.isNull("accuracyM")) obj.getDouble("accuracyM").toFloat() else null,
      speedMps = if (obj.has("speedMps") && !obj.isNull("speedMps")) obj.getDouble("speedMps").toFloat() else null,
      paused = obj.optBoolean("paused", false),
    )
  }
}

data class ActiveWalkMeta(
  val id: String,
  val accountId: String,
  val startedAt: Long,
  val status: String, // recording | paused | auto_paused | permission_lost
  val autoPauseEnabled: Boolean,
  val notificationUrl: String,
  val steps: Int,
  val distanceM: Double,
  val movingMs: Long,
  val lastTickMs: Long,
  val lastAccuracyM: Float?,
  val lastTickElapsedMs: Long? = null,
  /** The step counter when `steps` was last right, so steps taken while Android had closed the app still count. */
  val stepCounter: Float? = null,
) {
  fun toJson(): JSONObject = JSONObject().apply {
    put("id", id)
    put("accountId", accountId)
    put("startedAt", startedAt)
    put("status", status)
    put("autoPauseEnabled", autoPauseEnabled)
    put("notificationUrl", notificationUrl)
    put("steps", steps)
    put("distanceM", distanceM)
    put("movingMs", movingMs)
    put("lastTickMs", lastTickMs)
    if (lastAccuracyM != null) put("lastAccuracyM", lastAccuracyM.toDouble())
    if (lastTickElapsedMs != null) put("lastTickElapsedMs", lastTickElapsedMs)
    if (stepCounter != null) put("stepCounter", stepCounter.toDouble())
  }

  companion object {
    fun fromJson(obj: JSONObject): ActiveWalkMeta = ActiveWalkMeta(
      id = obj.getString("id"),
      accountId = obj.getString("accountId"),
      startedAt = obj.getLong("startedAt"),
      status = obj.optString("status", "paused"),
      autoPauseEnabled = obj.optBoolean("autoPauseEnabled", true),
      notificationUrl = obj.optString("notificationUrl", ""),
      steps = obj.optInt("steps", 0),
      distanceM = obj.optDouble("distanceM", 0.0),
      movingMs = obj.optLong("movingMs", 0L),
      lastTickMs = obj.optLong("lastTickMs", obj.getLong("startedAt")),
      lastAccuracyM = if (obj.has("lastAccuracyM") && !obj.isNull("lastAccuracyM")) obj.getDouble("lastAccuracyM").toFloat() else null,
      lastTickElapsedMs = if (obj.has("lastTickElapsedMs") && !obj.isNull("lastTickElapsedMs")) obj.getLong("lastTickElapsedMs") else null,
      stepCounter = if (obj.has("stepCounter") && !obj.isNull("stepCounter")) obj.getDouble("stepCounter").toFloat() else null,
    )
  }
}

/**
 * Crash-safe native persistence for an in-progress walk and hardware step counter.
 * In-progress walk files live in `noBackupFilesDir` so Android Auto Backup never
 * uploads transient GPS logs. Every file and preference key is scoped by `accountId`.
 */
object WalkStorage {
  private const val WAKING_START_HOUR = 7
  private const val WAKING_END_HOUR = 23

  private fun safeId(accountId: String): String =
    accountId.replace(Regex("[^a-zA-Z0-9_-]"), "_").take(64).ifEmpty { "default" }

  private fun metaFile(context: Context, accountId: String): File =
    File(context.noBackupFilesDir, "walk_meta_${safeId(accountId)}.json")

  private fun pointsFile(context: Context, accountId: String): File =
    File(context.noBackupFilesDir, "walk_points_${safeId(accountId)}.jsonl")

  private fun legacyMetaFile(context: Context, accountId: String): File =
    File(context.filesDir, "walk_meta_${safeId(accountId)}.json")

  private fun legacyPointsFile(context: Context, accountId: String): File =
    File(context.filesDir, "walk_points_${safeId(accountId)}.jsonl")

  @Synchronized
  fun saveMeta(context: Context, meta: ActiveWalkMeta): Boolean {
    val target = metaFile(context, meta.accountId)
    val tmp = File(target.parentFile, "${target.name}.tmp")
    return try {
      target.parentFile?.mkdirs()
      val payload = meta.toJson().toString()
      tmp.writeText(payload)
      if (!tmp.renameTo(target)) {
        target.writeText(payload)
        tmp.delete()
      }
      true
    } catch (_: Exception) {
      try { tmp.delete() } catch (_: Exception) {}
      false
    }
  }

  @Synchronized
  fun readMeta(context: Context, accountId: String): ActiveWalkMeta? {
    val primary = metaFile(context, accountId)
    val file = if (primary.exists()) primary else legacyMetaFile(context, accountId)
    if (!file.exists()) return null
    return try {
      ActiveWalkMeta.fromJson(JSONObject(file.readText()))
    } catch (_: Exception) {
      null
    }
  }

  /** The walk that was being recorded when the app was closed, whoever's it is. */
  @Synchronized
  fun findInterrupted(context: Context): ActiveWalkMeta? =
    context.noBackupFilesDir
      .listFiles { file -> file.name.startsWith("walk_meta_") && file.name.endsWith(".json") }
      .orEmpty()
      .mapNotNull { file ->
        try { ActiveWalkMeta.fromJson(JSONObject(file.readText())) } catch (_: Exception) { null }
      }
      // A search for GPS on the start page has no address, and is not a walk.
      .filter { it.notificationUrl.isNotBlank() && it.status != "paused" }
      .maxByOrNull { it.lastTickMs }

  @Synchronized
  fun appendPoint(context: Context, accountId: String, point: RawPoint): Boolean =
    appendPoints(context, accountId, listOf(point))

  @Synchronized
  fun appendPoints(context: Context, accountId: String, batch: List<RawPoint>): Boolean {
    if (batch.isEmpty()) return true
    val file = pointsFile(context, accountId)
    val before = file.length()
    return try {
      file.parentFile?.mkdirs()
      val sb = StringBuilder(batch.size * 120)
      for (pt in batch) {
        sb.append(pt.toJson().toString()).append('\n')
      }
      FileOutputStream(file, true).use { out ->
        out.write(sb.toString().toByteArray(Charsets.UTF_8))
        out.flush()
      }
      true
    } catch (_: Exception) {
      // A full disk can leave half a batch behind; the whole batch is written again later.
      try {
        if (file.exists() && file.length() > before) {
          RandomAccessFile(file, "rw").use { it.setLength(before) }
        }
      } catch (_: Exception) {
        // Nothing more to do; reading skips a broken line.
      }
      false
    }
  }

  @Synchronized
  fun readPoints(context: Context, accountId: String): List<RawPoint> {
    val primary = pointsFile(context, accountId)
    val file = if (primary.exists()) primary else legacyPointsFile(context, accountId)
    if (!file.exists()) return emptyList()
    val list = ArrayList<RawPoint>()
    try {
      BufferedReader(FileReader(file)).useLines { lines ->
        for (line in lines) {
          val trimmed = line.trim()
          if (trimmed.isEmpty()) continue
          try {
            list.add(RawPoint.fromJson(JSONObject(trimmed)))
          } catch (_: Exception) {
            // Skip any truncated trailing line from a hard kill.
          }
        }
      }
    } catch (_: Exception) {
      // Return whatever points were read cleanly.
    }
    return list
  }

  @Synchronized
  fun clearActive(context: Context, accountId: String) {
    metaFile(context, accountId).delete()
    pointsFile(context, accountId).delete()
    legacyMetaFile(context, accountId).delete()
    legacyPointsFile(context, accountId).delete()
  }

  // ---- Daily hardware step counter (fallback when Health Connect is off) ----

  private fun stepPrefs(context: Context, accountId: String) =
    context.getSharedPreferences("walk_sensor_${safeId(accountId)}", Context.MODE_PRIVATE)

  private fun dateKeyOf(ms: Long): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date(ms))

  /**
   * Splits `deltaSteps` over local calendar days in [startMs, endMs] weighted
   * by waking hours (7 AM to 11 PM), with largest-remainder rounding so shares
   * sum to `deltaSteps`.
   */
  private fun splitStepsByWakingHours(deltaSteps: Long, startMs: Long, endMs: Long): Map<String, Int> {
    if (deltaSteps <= 0L) return emptyMap()
    if (endMs <= startMs) return mapOf(dateKeyOf(endMs) to deltaSteps.toInt())

    data class Bucket(val dateKey: String, val wakingMs: Long, val rawMs: Long)
    val buckets = ArrayList<Bucket>()
    val cal = Calendar.getInstance().apply {
      timeInMillis = startMs
      set(Calendar.HOUR_OF_DAY, 0)
      set(Calendar.MINUTE, 0)
      set(Calendar.SECOND, 0)
      set(Calendar.MILLISECOND, 0)
    }
    val endCal = Calendar.getInstance().apply {
      timeInMillis = endMs
      set(Calendar.HOUR_OF_DAY, 0)
      set(Calendar.MINUTE, 0)
      set(Calendar.SECOND, 0)
      set(Calendar.MILLISECOND, 0)
    }
    val endDayStart = endCal.timeInMillis

    while (cal.timeInMillis <= endDayStart && buckets.size < 60) {
      val dayStart = cal.timeInMillis
      val key = dateKeyOf(dayStart)
      val wakeStart = (cal.clone() as Calendar).apply { set(Calendar.HOUR_OF_DAY, WAKING_START_HOUR) }.timeInMillis
      val wakeEnd = (cal.clone() as Calendar).apply { set(Calendar.HOUR_OF_DAY, WAKING_END_HOUR) }.timeInMillis
      cal.add(Calendar.DAY_OF_YEAR, 1)
      val dayEnd = cal.timeInMillis

      val rawMs = (minOf(endMs, dayEnd) - maxOf(startMs, dayStart)).coerceAtLeast(0L)
      val wakingMs = (minOf(endMs, wakeEnd) - maxOf(startMs, wakeStart)).coerceAtLeast(0L)
      if (rawMs > 0L) {
        buckets.add(Bucket(key, wakingMs, rawMs))
      }
    }

    if (buckets.isEmpty()) return mapOf(dateKeyOf(endMs) to deltaSteps.toInt())

    val totalWaking = buckets.sumOf { it.wakingMs }
    val useWaking = totalWaking > 0L
    val totalWeight = if (useWaking) totalWaking else buckets.sumOf { it.rawMs }
    if (totalWeight <= 0L) return mapOf(dateKeyOf(endMs) to deltaSteps.toInt())

    data class Share(val dateKey: String, var count: Int, val rem: Double)
    val shares = buckets.map { b ->
      val w = if (useWaking) b.wakingMs else b.rawMs
      val exact = deltaSteps.toDouble() * w.toDouble() / totalWeight.toDouble()
      val base = floor(exact).toInt()
      Share(b.dateKey, base, exact - base)
    }
    val remainder = (deltaSteps.toInt() - shares.sumOf { it.count }).coerceAtLeast(0)
    shares.sortedByDescending { it.rem }.take(remainder).forEach { it.count += 1 }

    val out = HashMap<String, Int>()
    for (s in shares) {
      if (s.count > 0) out[s.dateKey] = s.count
    }
    return out
  }

  /**
   * Records a raw `Sensor.TYPE_STEP_COUNTER` reading (steps since boot) and
   * returns the updated map of YYYY-MM-DD -> steps (last 40 days).
   * - First reading establishes the baseline only (no first-day guess).
   * - Multi-day deltas are split across days by waking hours (7 AM to 11 PM).
   */
  @Synchronized
  fun recordHardwareStepTotal(context: Context, accountId: String, cumulativeSinceBoot: Float): Map<String, Int> {
    val prefs = stepPrefs(context, accountId)
    val nowMs = System.currentTimeMillis()
    val today = dateKeyOf(nowMs)
    val current = cumulativeSinceBoot.toLong().coerceAtLeast(0L)
    val hasPrev = prefs.contains("last_counter")
    val prev = prefs.getLong("last_counter", current)
    val prevMs = prefs.getLong("last_reading_ms", 0L)
    val bootMs = (nowMs - SystemClock.elapsedRealtime()).coerceAtLeast(0L)
    if (hasPrev && isLateStepReading(current, prev, bootMs, prevMs)) return readSensorDailySteps(context, accountId)

    val editor = prefs.edit()
      .putLong("last_counter", current)
      .putLong("last_reading_ms", nowMs)
      .putString("last_date", today)

    if (hasPrev) {
      val (delta, intervalStartMs) = if (current >= prev) {
        (current - prev) to (if (prevMs > 0L) prevMs else nowMs)
      } else {
        // Device rebooted: counter reset to 0 at boot.
        current to bootMs
      }

      if (delta > 0L) {
        val splits = splitStepsByWakingHours(delta, intervalStartMs, nowMs)
        for ((dateKey, added) in splits) {
          val existing = prefs.getInt("day_$dateKey", 0)
          editor.putInt("day_$dateKey", (existing + added).coerceAtLeast(0))
        }
      }
    }

    // Prune entries older than 40 days.
    val dayKeys = prefs.all.keys.filter { it.startsWith("day_") }.sorted()
    if (dayKeys.size > 40) {
      for (old in dayKeys.take(dayKeys.size - 40)) editor.remove(old)
    }
    editor.apply()
    return readSensorDailySteps(context, accountId)
  }

  @Synchronized
  fun readSensorDailySteps(context: Context, accountId: String): Map<String, Int> {
    val prefs = stepPrefs(context, accountId)
    val result = HashMap<String, Int>()
    for ((k, v) in prefs.all) {
      if (k.startsWith("day_") && v is Int) {
        result[k.removePrefix("day_")] = v
      }
    }
    return result
  }
}
