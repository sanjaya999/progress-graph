package expo.modules.walktracker

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseRoute
import androidx.health.connect.client.records.ExerciseRouteResult
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.metadata.Device
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import androidx.health.connect.client.units.Length
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.Period
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * Android Health Connect (`androidx.health.connect:connect-client:1.1.0`) bridge.
 * Reads 30-day daily steps/distance and walking/hiking exercise sessions (with
 * routes when available), and optionally exports finished app walks.
 *
 * Guarded to API 28+ (Android 9+, Health Connect's minimum supported SDK).
 */
object HealthConnectBridge {
  private val READ_PERMISSIONS: Set<String> = setOf(
    HealthPermission.getReadPermission(StepsRecord::class),
    HealthPermission.getReadPermission(DistanceRecord::class),
    HealthPermission.getReadPermission(ExerciseSessionRecord::class),
  )

  private val WRITE_PERMISSIONS: Set<String> = setOf(
    HealthPermission.getWritePermission(StepsRecord::class),
    HealthPermission.getWritePermission(DistanceRecord::class),
    HealthPermission.getWritePermission(ExerciseSessionRecord::class),
    HealthPermission.PERMISSION_WRITE_EXERCISE_ROUTE,
  )

  fun sdkStatus(context: Context): String {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return "unavailable"
    return when (HealthConnectClient.getSdkStatus(context)) {
      HealthConnectClient.SDK_AVAILABLE -> "available"
      HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "update_required"
      else -> "unavailable"
    }
  }

  private fun clientOrNull(context: Context): HealthConnectClient? {
    if (sdkStatus(context) != "available") return null
    return try {
      HealthConnectClient.getOrCreate(context)
    } catch (_: Exception) {
      null
    }
  }

  suspend fun grantedFlags(context: Context): Pair<Boolean, Boolean> {
    val client = clientOrNull(context) ?: return false to false
    return try {
      val granted = client.permissionController.getGrantedPermissions()
      val read = granted.contains(HealthPermission.getReadPermission(StepsRecord::class))
      val write = granted.contains(HealthPermission.getWritePermission(ExerciseSessionRecord::class))
      read to write
    } catch (_: Exception) {
      false to false
    }
  }

  fun createPermissionIntent(context: Context, includeWrite: Boolean): Intent? {
    if (sdkStatus(context) != "available") return null
    val perms = if (includeWrite) READ_PERMISSIONS + WRITE_PERMISSIONS else READ_PERMISSIONS
    return try {
      val contract = PermissionController.createRequestPermissionResultContract()
      contract.createIntent(context, perms)
    } catch (_: Exception) {
      null
    }
  }

  suspend fun readDays(context: Context, days: Int): List<Map<String, Any>> {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return emptyList()
    val client = clientOrNull(context) ?: return emptyList()
    val granted = try {
      client.permissionController.getGrantedPermissions()
    } catch (_: Exception) {
      return emptyList()
    }
    val canSteps = granted.contains(HealthPermission.getReadPermission(StepsRecord::class))
    val canDistance = granted.contains(HealthPermission.getReadPermission(DistanceRecord::class))
    if (!canSteps && !canDistance) return emptyList()

    val today = LocalDate.now()
    val startLocal: LocalDateTime = today.minusDays((days - 1).toLong()).atStartOfDay()
    val endLocal: LocalDateTime = today.plusDays(1).atStartOfDay()
    val formatter = DateTimeFormatter.ISO_LOCAL_DATE

    val metrics = buildSet {
      if (canSteps) add(StepsRecord.COUNT_TOTAL)
      if (canDistance) add(DistanceRecord.DISTANCE_TOTAL)
    }

    val buckets = client.aggregateGroupByPeriod(
      AggregateGroupByPeriodRequest(
        metrics = metrics,
        timeRangeFilter = TimeRangeFilter.between(startLocal, endLocal),
        timeRangeSlicer = Period.ofDays(1),
      ),
    )

    return buckets.mapNotNull { bucket ->
      val dateKey = bucket.startTime.toLocalDate().format(formatter)
      val steps = if (canSteps) (bucket.result[StepsRecord.COUNT_TOTAL] ?: 0L).toInt() else 0
      val distM = if (canDistance) (bucket.result[DistanceRecord.DISTANCE_TOTAL]?.inMeters ?: 0.0) else 0.0
      if (steps <= 0 && distM <= 0.0) return@mapNotNull null
      mapOf(
        "dateKey" to dateKey,
        "steps" to steps,
        "distanceM" to distM,
      )
    }
  }

  suspend fun readWalks(context: Context, days: Int): List<Map<String, Any?>> {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return emptyList()
    val client = clientOrNull(context) ?: return emptyList()
    val granted = try {
      client.permissionController.getGrantedPermissions()
    } catch (_: Exception) {
      return emptyList()
    }
    if (!granted.contains(HealthPermission.getReadPermission(ExerciseSessionRecord::class))) {
      return emptyList()
    }
    val canSteps = granted.contains(HealthPermission.getReadPermission(StepsRecord::class))
    val canDistance = granted.contains(HealthPermission.getReadPermission(DistanceRecord::class))

    val zone = ZoneId.systemDefault()
    val end = Instant.now()
    val start = LocalDate.now(zone).minusDays((days - 1).toLong()).atStartOfDay(zone).toInstant()
    val formatter = DateTimeFormatter.ISO_LOCAL_DATE

    val response = client.readRecords(
      ReadRecordsRequest(
        recordType = ExerciseSessionRecord::class,
        timeRangeFilter = TimeRangeFilter.between(start, end),
      ),
    )

    val out = ArrayList<Map<String, Any?>>()
    for (session in response.records) {
      val isWalk = session.exerciseType == ExerciseSessionRecord.EXERCISE_TYPE_WALKING ||
        session.exerciseType == ExerciseSessionRecord.EXERCISE_TYPE_HIKING
      if (!isWalk) continue

      val pkg = session.metadata.dataOrigin.packageName
      val appLabel = resolveAppLabel(context, pkg)
      val dateKey = session.startTime.atZone(zone).toLocalDate().format(formatter)

      var distanceM = 0.0
      var steps = 0
      if (canSteps || canDistance) {
        try {
          val metrics = buildSet {
            if (canSteps) add(StepsRecord.COUNT_TOTAL)
            if (canDistance) add(DistanceRecord.DISTANCE_TOTAL)
          }
          val agg = client.aggregate(
            AggregateRequest(
              metrics = metrics,
              timeRangeFilter = TimeRangeFilter.between(session.startTime, session.endTime),
              dataOriginFilter = setOf(session.metadata.dataOrigin),
            ),
          )
          if (canDistance) distanceM = agg[DistanceRecord.DISTANCE_TOTAL]?.inMeters ?: 0.0
          if (canSteps) steps = (agg[StepsRecord.COUNT_TOTAL] ?: 0L).toInt()
        } catch (_: Exception) {
          // Session still displays even if aggregate fails.
        }
      }

      val routePoints = ArrayList<Map<String, Any?>>()
      val routeResult = session.exerciseRouteResult
      if (routeResult is ExerciseRouteResult.Data) {
        for (loc in routeResult.exerciseRoute.route) {
          routePoints.add(
            mapOf(
              "lat" to loc.latitude,
              "lng" to loc.longitude,
              "timeMs" to loc.time.toEpochMilli().toDouble(),
              "altitudeM" to loc.altitude?.inMeters,
            ),
          )
        }
      }

      out.add(
        mapOf(
          "externalId" to session.metadata.id,
          "title" to (session.title?.takeIf { it.isNotBlank() } ?: "Walk"),
          "sourceApp" to appLabel,
          "startedAt" to session.startTime.toEpochMilli().toDouble(),
          "endedAt" to session.endTime.toEpochMilli().toDouble(),
          "dateKey" to dateKey,
          "distanceM" to distanceM,
          "steps" to steps,
          "route" to routePoints,
        ),
      )
    }
    return out
  }

  suspend fun writeWalk(context: Context, walk: Map<String, Any?>): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return false
    val client = clientOrNull(context) ?: return false
    val granted = try {
      client.permissionController.getGrantedPermissions()
    } catch (_: Exception) {
      return false
    }
    if (!granted.contains(HealthPermission.getWritePermission(ExerciseSessionRecord::class))) {
      return false
    }

    val id = (walk["id"] as? String).orEmpty()
    val title = (walk["title"] as? String).orEmpty().ifBlank { "Walk" }
    val startedAtMs = (walk["startedAt"] as? Number)?.toLong() ?: return false
    val endedAtMs = (walk["endedAt"] as? Number)?.toLong() ?: return false
    if (endedAtMs <= startedAtMs) return false
    val distanceM = (walk["distanceM"] as? Number)?.toDouble() ?: 0.0
    val steps = (walk["steps"] as? Number)?.toLong() ?: 0L

    val startInstant = Instant.ofEpochMilli(startedAtMs)
    val endInstant = Instant.ofEpochMilli(endedAtMs)
    val zone = ZoneId.systemDefault()
    val startOffset = zone.rules.getOffset(startInstant)
    val endOffset = zone.rules.getOffset(endInstant)
    val device = Device(type = Device.TYPE_PHONE)

    @Suppress("UNCHECKED_CAST")
    val rawRoute = (walk["route"] as? List<Map<String, Any?>>).orEmpty()
    val canWriteRoute = granted.contains(HealthPermission.PERMISSION_WRITE_EXERCISE_ROUTE)
    val exerciseRoute = if (canWriteRoute && rawRoute.size >= 2) {
      // Health Connect requires route timestamps to be strictly increasing and strictly before endTime.
      val maxRouteMs = endedAtMs - 1L
      var prevMs = startedAtMs - 1L
      val locs = ArrayList<ExerciseRoute.Location>()
      for (pt in rawRoute) {
        val lat = (pt["lat"] as? Number)?.toDouble() ?: continue
        val lng = (pt["lng"] as? Number)?.toDouble() ?: continue
        val rawMs = (pt["timeMs"] as? Number)?.toLong() ?: continue
        val candidate = rawMs.coerceAtLeast(startedAtMs)
        val tMs = if (candidate <= prevMs) prevMs + 1L else candidate
        if (tMs > maxRouteMs) break
        prevMs = tMs
        val alt = (pt["altitudeM"] as? Number)?.toDouble()
        locs.add(
          ExerciseRoute.Location(
            time = Instant.ofEpochMilli(tMs),
            latitude = lat,
            longitude = lng,
            altitude = alt?.let { Length.meters(it) },
          ),
        )
      }
      if (locs.size >= 2) ExerciseRoute(locs) else null
    } else {
      null
    }

    val records = ArrayList<Record>()
    records.add(
      ExerciseSessionRecord(
        startTime = startInstant,
        startZoneOffset = startOffset,
        endTime = endInstant,
        endZoneOffset = endOffset,
        exerciseType = ExerciseSessionRecord.EXERCISE_TYPE_WALKING,
        title = title,
        exerciseRoute = exerciseRoute,
        metadata = Metadata.activelyRecorded(device = device, clientRecordId = "pg-walk-$id"),
      ),
    )

    if (distanceM > 0 && granted.contains(HealthPermission.getWritePermission(DistanceRecord::class))) {
      records.add(
        DistanceRecord(
          startTime = startInstant,
          startZoneOffset = startOffset,
          endTime = endInstant,
          endZoneOffset = endOffset,
          distance = Length.meters(distanceM),
          metadata = Metadata.activelyRecorded(device = device, clientRecordId = "pg-dist-$id"),
        ),
      )
    }

    if (steps > 0 && granted.contains(HealthPermission.getWritePermission(StepsRecord::class))) {
      records.add(
        StepsRecord(
          startTime = startInstant,
          startZoneOffset = startOffset,
          endTime = endInstant,
          endZoneOffset = endOffset,
          count = steps,
          metadata = Metadata.activelyRecorded(device = device, clientRecordId = "pg-steps-$id"),
        ),
      )
    }

    client.insertRecords(records)
    return true
  }

  private fun resolveAppLabel(context: Context, packageName: String): String {
    if (packageName == context.packageName) return packageName
    return try {
      val pm = context.packageManager
      val info = pm.getApplicationInfo(packageName, 0)
      pm.getApplicationLabel(info).toString()
    } catch (_: PackageManager.NameNotFoundException) {
      packageName
    }
  }
}
