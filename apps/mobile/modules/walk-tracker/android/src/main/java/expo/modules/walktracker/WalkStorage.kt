package expo.modules.walktracker

import android.content.Context
import org.json.JSONObject
import java.io.BufferedReader
import java.io.File
import java.io.FileOutputStream
import java.io.FileReader
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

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
    )
  }
}

/**
 * Crash-safe native persistence for an in-progress walk and hardware step counter.
 * Every file and preference key is scoped by `accountId` so switching accounts
 * never leaks one person's walk or steps to another.
 */
object WalkStorage {
  private fun safeId(accountId: String): String =
    accountId.replace(Regex("[^a-zA-Z0-9_-]"), "_").take(64).ifEmpty { "default" }

  private fun metaFile(context: Context, accountId: String): File =
    File(context.filesDir, "walk_meta_${safeId(accountId)}.json")

  private fun pointsFile(context: Context, accountId: String): File =
    File(context.filesDir, "walk_points_${safeId(accountId)}.jsonl")

  @Synchronized
  fun saveMeta(context: Context, meta: ActiveWalkMeta) {
    val target = metaFile(context, meta.accountId)
    val tmp = File(target.parentFile, "${target.name}.tmp")
    tmp.writeText(meta.toJson().toString())
    if (!tmp.renameTo(target)) {
      target.writeText(meta.toJson().toString())
      tmp.delete()
    }
  }

  @Synchronized
  fun readMeta(context: Context, accountId: String): ActiveWalkMeta? {
    val file = metaFile(context, accountId)
    if (!file.exists()) return null
    return try {
      ActiveWalkMeta.fromJson(JSONObject(file.readText()))
    } catch (_: Exception) {
      null
    }
  }

  @Synchronized
  fun appendPoint(context: Context, accountId: String, point: RawPoint) {
    val file = pointsFile(context, accountId)
    FileOutputStream(file, true).use { out ->
      out.write((point.toJson().toString() + "\n").toByteArray(Charsets.UTF_8))
      out.flush()
    }
  }

  @Synchronized
  fun readPoints(context: Context, accountId: String): List<RawPoint> {
    val file = pointsFile(context, accountId)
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
  }

  // ---- Daily hardware step counter (fallback when Health Connect is off) ----

  private fun stepPrefs(context: Context, accountId: String) =
    context.getSharedPreferences("walk_sensor_${safeId(accountId)}", Context.MODE_PRIVATE)

  fun todayKey(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

  /**
   * Records a raw `Sensor.TYPE_STEP_COUNTER` reading (steps since boot) and
   * returns the updated map of YYYY-MM-DD -> steps (last 35 days).
   */
  @Synchronized
  fun recordHardwareStepTotal(context: Context, accountId: String, cumulativeSinceBoot: Float): Map<String, Int> {
    val prefs = stepPrefs(context, accountId)
    val today = todayKey()
    val current = cumulativeSinceBoot.toLong().coerceAtLeast(0L)
    val hasPrev = prefs.contains("last_counter")
    val prev = prefs.getLong("last_counter", current)
    val delta = if (!hasPrev) {
      0L
    } else if (current >= prev) {
      current - prev
    } else {
      // Device rebooted: counter reset to 0.
      current
    }

    val existingToday = prefs.getInt("day_$today", 0)
    val updatedToday = (existingToday + delta.toInt()).coerceAtLeast(0)
    val editor = prefs.edit()
      .putLong("last_counter", current)
      .putString("last_date", today)
      .putInt("day_$today", updatedToday)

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
