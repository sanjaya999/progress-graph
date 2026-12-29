package expo.modules.walktracker

import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Pure Kotlin port of `apps/mobile/src/lib/walk/smooth.ts` and `cleanTrack` /
 * `createLiveTrack` from `apps/mobile/src/lib/walk/math.ts`.
 *
 * Free of Android imports so it runs directly as JVM unit tests and keeps the
 * live notification distance in agreement with the recording and detail screens.
 */

data class TrackFix(
  val lat: Double,
  val lng: Double,
  val timeMs: Long,
  val altitudeM: Double? = null,
  val accuracyM: Double? = null,
  val speedMps: Double? = null,
  val paused: Boolean = false,
)

data class SmoothPoint(
  val lat: Double,
  val lng: Double,
  /** Speed along the smoothed path (m/s). */
  val speedMps: Double,
)

data class CleanTrackPoint(
  val lat: Double,
  val lng: Double,
  val timeMs: Long,
  val altitudeM: Double?,
  val segment: Int,
)

/**
 * True for a reading of the step counter that arrives after a newer one. The counter also falls
 * when the phone restarts, and then its whole value is new steps; that needs a start of the phone
 * after the last reading. Only a small step back counts, because the clock may have been changed.
 */
internal fun isLateStepReading(current: Long, previous: Long, bootMs: Long, previousMs: Long): Boolean =
  current < previous && previous - current <= 1_000L && bootMs <= previousMs

object WalkTrackMath {
  const val EARTH_RADIUS_M = 6_371_000.0
  const val DEG_TO_RAD = Math.PI / 180.0

  /** How quickly a walker changes speed or direction, as acceleration noise (m²/s³). */
  const val AGILITY = 0.06
  /** Above this speed (m/s) someone rides, and brakes and turns harder the faster it goes. */
  const val RIDE_AGILITY_MPS = 4.0
  /** One fix after the other shares most of its error, so each counts for less than its accuracy says. */
  const val SHARED_ERROR = 5.0
  /** Accuracy is the radius that holds 68% of the fixes, which is 1.5 standard deviations per axis. */
  const val RADIUS_TO_SIGMA = 1.5
  const val UNKNOWN_ACCURACY_M = 10.0
  const val BEST_ACCURACY_M = 3.0
  /** Reported speeds below this mean standing still, give or take STILL_SIGMA (m/s). */
  const val STILL_SPEED_MPS = 0.4
  const val STILL_SIGMA = 0.35
  /** Ignore a reported standstill when position clearly moved in the 15 s window. */
  const val STILL_CHECK_MS = 15_000L
  const val STILL_CHECK_MPS = 0.8
  const val STILL_CHECK_RADII = 2.5

  const val MAX_ACCURACY_M = 35.0
  /** A faster jump is a GPS spike, unless the phone's speed or the fixes after it say it was a ride. */
  const val MAX_PLAUSIBLE_SPEED_MPS = 8.5
  /** Nothing on roads or rails is faster. */
  const val MAX_RIDE_SPEED_MPS = 70.0
  /** A phone without a speed is riding when this many fixes move on together for this long, at least this fast. */
  const val RIDE_FIXES = 4
  const val RIDE_MS = 10_000L
  const val RIDE_MPS = 5.0
  const val DRIFT_SPEED_MPS = 0.35
  const val MIN_MOVE_METRES = 3.0
  /** Fixes further apart than this are smoothed on their own. The route still joins them. */
  const val MAX_SEGMENT_GAP_MS = 120_000L
  /** Someone who got less far than this during such a gap was standing still. */
  const val GAP_MOVE_METRES = 20.0

  /** Fixes the live track still smooths, once there are too many to redo at every update. */
  const val LIVE_MAX = 900
  /** The newest fixes stay open to correction, and as many before them only warm the filter up. */
  const val LIVE_OPEN = 300

  fun haversineM(lat1: Double, lng1: Double, lat2: Double, lng2: Double): Double {
    val dLat = (lat2 - lat1) * DEG_TO_RAD
    val dLng = (lng2 - lng1) * DEG_TO_RAD
    val a =
      sin(dLat / 2.0) * sin(dLat / 2.0) +
        cos(lat1 * DEG_TO_RAD) * cos(lat2 * DEG_TO_RAD) * sin(dLng / 2.0) * sin(dLng / 2.0)
    return 2.0 * EARTH_RADIUS_M * atan2(sqrt(a), sqrt(1.0 - a))
  }

  private fun speedBetween(a: TrackFix, b: TrackFix): Double =
    haversineM(a.lat, a.lng, b.lat, b.lng) / ((b.timeMs - a.timeMs) / 1000.0)

  /**
   * Whether `b` can follow `a`. The phone's own speed comes from the satellites' Doppler shift, so
   * a wrong position does not change it.
   */
  internal fun follows(a: TrackFix, b: TrackFix): Boolean {
    val reported = maxOf(a.speedMps?.takeIf { it.isFinite() } ?: 0.0, b.speedMps?.takeIf { it.isFinite() } ?: 0.0)
    return speedBetween(a, b) <= (reported * 1.5 + 5.0).coerceIn(MAX_PLAUSIBLE_SPEED_MPS, MAX_RIDE_SPEED_MPS)
  }

  /** Adds a fix that was too far away to follow. True when they keep moving on, as a ride does and a wrong position does not. */
  internal fun isRidingWith(far: ArrayList<TrackFix>, fix: TrackFix): Boolean {
    val last = far.lastOrNull()
    if (last != null && fix.timeMs <= last.timeMs) return false
    if (last != null && speedBetween(last, fix) > MAX_RIDE_SPEED_MPS) far.clear()
    far.add(fix)
    val first = far.first()
    return far.size >= RIDE_FIXES && fix.timeMs - first.timeMs >= RIDE_MS && speedBetween(first, fix) > RIDE_MPS
  }

  /**
   * How much of `ms` someone was moving who got `distanceM` further meanwhile: as long as walking
   * that far takes at 1 m/s. The rest was a stop.
   */
  fun movingMsFor(distanceM: Double, ms: Long): Long =
    minOf(ms, (distanceM * 1000.0).toLong()).coerceAtLeast(0L)

  /** One axis: position and speed, their covariance, and what the backward pass needs. */
  internal class Axis(size: Int) {
    var x = 0.0
    var v = 0.0
    var pxx = 0.0
    var pxv = 0.0
    /** The first fix says nothing about the speed. */
    var pvv = 10.0
    val after = DoubleArray(size * 5)
    val before = DoubleArray(size * 5)

    private fun keep(into: DoubleArray, i: Int) {
      val base = i * 5
      into[base] = x
      into[base + 1] = v
      into[base + 2] = pxx
      into[base + 3] = pxv
      into[base + 4] = pvv
    }

    fun begin(position: Double, variance: Double) {
      x = position
      v = 0.0
      pxx = variance
      pxv = 0.0
      pvv = 10.0
      keep(after, 0)
    }

    fun predict(i: Int, dt: Double, agility: Double) {
      x += v * dt
      pxx += dt * (2.0 * pxv + dt * pvv) + (agility * dt * dt * dt) / 3.0
      pxv += dt * pvv + (agility * dt * dt) / 2.0
      pvv += agility * dt
      keep(before, i)
    }

    fun seePosition(position: Double, variance: Double) {
      val s = pxx + variance
      val gx = pxx / s
      val gv = pxv / s
      val off = position - x
      x += gx * off
      v += gv * off
      pvv -= gv * pxv
      pxv -= gx * pxv
      pxx -= gx * pxx
    }

    fun seeStill() {
      val s = pvv + STILL_SIGMA * STILL_SIGMA
      val gx = pxv / s
      val gv = pvv / s
      x -= gx * v
      v -= gv * v
      pxx -= gx * pxv
      pxv -= gx * pvv
      pvv -= gv * pvv
    }

    fun done(i: Int) {
      keep(after, i)
    }

    /** Rauch-Tung-Striebel: leaves the smoothed position and speed in `after`. */
    fun goBack(times: DoubleArray) {
      for (i in times.size - 2 downTo 0) {
        val a = i * 5
        val n = a + 5
        val dt = times[i + 1] - times[i]
        val apxx = after[a + 2]
        val apxv = after[a + 3]
        val apvv = after[a + 4]
        val nxx = before[n + 2]
        val nxv = before[n + 3]
        val nvv = before[n + 4]
        val det = nxx * nvv - nxv * nxv
        if (!(det > 0.0)) continue
        val cxx = apxx + dt * apxv
        val cvx = apxv + dt * apvv
        val gxx = (cxx * nvv - apxv * nxv) / det
        val gxv = (apxv * nxx - cxx * nxv) / det
        val gvx = (cvx * nvv - apvv * nxv) / det
        val gvv = (apvv * nxx - cvx * nxv) / det
        val dx = after[n] - before[n]
        val dv = after[n + 1] - before[n + 1]
        after[a] += gxx * dx + gxv * dv
        after[a + 1] += gvx * dx + gvv * dv
      }
    }
  }

  internal fun agilityOf(east: Axis, north: Axis): Double {
    val ride = maxOf(1.0, hypot(east.v, north.v) / RIDE_AGILITY_MPS)
    return AGILITY * ride * ride
  }

  /** The fixes must be in order of time, without a pause in between. Returns one point for each. */
  fun smoothStretch(fixes: List<TrackFix>): List<SmoothPoint> {
    val size = fixes.size
    if (size == 0) return emptyList()
    val lat0 = fixes[0].lat
    val lng0 = fixes[0].lng
    val northM = DEG_TO_RAD * EARTH_RADIUS_M
    val eastM = northM * maxOf(0.01, cos(lat0 * DEG_TO_RAD))
    val times = DoubleArray(size)
    val east = Axis(size)
    val north = Axis(size)

    var before = 0
    var after = 0

    for (i in 0 until size) {
      val fix = fixes[i]
      while (fixes[before].timeMs < fix.timeMs - STILL_CHECK_MS) before++
      while (after + 1 < size && fixes[after + 1].timeMs <= fix.timeMs + STILL_CHECK_MS) after++
      times[i] = (fix.timeMs - fixes[0].timeMs) / 1000.0
      val accuracy = fix.accuracyM?.takeIf { it.isFinite() } ?: UNKNOWN_ACCURACY_M
      val sigma = maxOf(BEST_ACCURACY_M, accuracy) / RADIUS_TO_SIGMA
      val variance = sigma * sigma * SHARED_ERROR
      val x = (fix.lng - lng0) * eastM
      val y = (fix.lat - lat0) * northM
      if (i == 0) {
        east.begin(x, variance)
        north.begin(y, variance)
      } else {
        val dt = times[i] - times[i - 1]
        val agility = agilityOf(east, north)
        east.predict(i, dt, agility)
        north.predict(i, dt, agility)
        east.seePosition(x, variance)
        north.seePosition(y, variance)
      }
      if (fix.speedMps != null && fix.speedMps >= 0.0 && fix.speedMps < STILL_SPEED_MPS) {
        val a = fixes[before]
        val b = fixes[after]
        val moved = hypot((b.lng - a.lng) * eastM, (b.lat - a.lat) * northM)
        val walked = maxOf((STILL_CHECK_MPS * (b.timeMs - a.timeMs)) / 1000.0, STILL_CHECK_RADII * accuracy)
        if (moved <= walked) {
          east.seeStill()
          north.seeStill()
        }
      }
      east.done(i)
      north.done(i)
    }
    east.goBack(times)
    north.goBack(times)

    val out = ArrayList<SmoothPoint>(size)
    for (i in 0 until size) {
      out.add(
        SmoothPoint(
          lat = lat0 + north.after[i * 5] / northM,
          lng = lng0 + east.after[i * 5] / eastM,
          speedMps = hypot(east.after[i * 5 + 1], north.after[i * 5 + 1]),
        ),
      )
    }
    return out
  }

  /** Exact port of TypeScript `cleanTrack`. */
  fun cleanTrack(raw: List<TrackFix>): List<CleanTrackPoint> {
    val stretches = ArrayList<Pair<Int, ArrayList<TrackFix>>>()
    var segment = -1
    var paused = true
    // Too far away to follow the last fix. A spike, or the start of a ride.
    val far = ArrayList<TrackFix>()
    for (pt in raw) {
      if (pt.paused) {
        paused = true
        continue
      }
      if (!pt.lat.isFinite() || !pt.lng.isFinite()) continue
      if (abs(pt.lat) > 90.0 || abs(pt.lng) > 180.0) continue
      if (pt.accuracyM != null && pt.accuracyM.isFinite() && pt.accuracyM > MAX_ACCURACY_M) continue

      val fixes = stretches.lastOrNull()?.second
      val prev = fixes?.lastOrNull()
      if (prev != null && pt.timeMs < prev.timeMs) continue
      if (fixes == null || prev == null || paused || pt.timeMs - prev.timeMs > MAX_SEGMENT_GAP_MS) {
        // Only a pause by hand breaks the route. After a gap it goes on in a straight line that counts.
        if (prev == null || paused || speedBetween(prev, pt) > MAX_RIDE_SPEED_MPS) segment++
        stretches.add(segment to arrayListOf(pt))
        paused = false
        far.clear()
        continue
      }
      if (pt.timeMs == prev.timeMs) continue
      if (follows(prev, pt)) {
        fixes.add(pt)
        far.clear()
      } else if (isRidingWith(far, pt)) {
        fixes.addAll(far)
        far.clear()
      }
    }

    val kept = ArrayList<CleanTrackPoint>()
    for ((segmentOfStretch, fixes) in stretches) {
      val smooth = smoothStretch(fixes)
      for (i in fixes.indices) {
        val sp = smooth[i]
        val last = kept.lastOrNull()
        if (last != null && last.segment == segmentOfStretch) {
          val moved = haversineM(last.lat, last.lng, sp.lat, sp.lng)
          val stood = if (i == 0) moved < GAP_MOVE_METRES else sp.speedMps < DRIFT_SPEED_MPS || moved < MIN_MOVE_METRES
          if (stood) continue
        }
        val orig = fixes[i]
        val alt = orig.altitudeM?.takeIf { it.isFinite() }
        kept.add(CleanTrackPoint(sp.lat, sp.lng, orig.timeMs, alt, segmentOfStretch))
      }
    }
    return kept
  }

  fun trackDistanceM(points: List<CleanTrackPoint>): Double {
    var dist = 0.0
    for (i in 1 until points.size) {
      val prev = points[i - 1]
      val curr = points[i]
      if (curr.segment != prev.segment) continue
      dist += haversineM(prev.lat, prev.lng, curr.lat, curr.lng)
    }
    return dist
  }
}

/**
 * Exact port of TypeScript `createLiveTrack`: keeps the settled/open window
 * (`LIVE_MAX = 900`, `LIVE_OPEN = 300`) so long walks stay fast and notification
 * distance matches the recording and saved screens.
 */
class LiveTrackSmoother {
  private var settled: List<CleanTrackPoint> = emptyList()
  private var settledDistanceM: Double = 0.0
  private var settledLast: CleanTrackPoint? = null
  private var settledUntil: Long = Long.MIN_VALUE
  private var from: Int = 0
  private var startMs: Long? = null
  private var fromMs: Long? = null

  fun reset() {
    settled = emptyList()
    settledDistanceM = 0.0
    settledLast = null
    settledUntil = Long.MIN_VALUE
    from = 0
    startMs = null
    fromMs = null
  }

  private fun computeOpen(raw: List<TrackFix>, keepSettledList: Boolean): List<CleanTrackPoint> {
    val firstTime = raw.firstOrNull()?.timeMs
    val fromTime = if (from < raw.size) raw[from].timeMs else null
    if (firstTime != startMs || fromTime != fromMs) {
      settled = emptyList()
      settledDistanceM = 0.0
      settledLast = null
      settledUntil = Long.MIN_VALUE
      from = 0
      startMs = firstTime
      fromMs = firstTime
    }
    if (raw.isEmpty()) return emptyList()

    val recent = WalkTrackMath.cleanTrack(raw.subList(from, raw.size))
    val known = settledLast
    val shift = if (known != null) {
      val recentKnownSeg = recent.lastOrNull { it.timeMs <= settledUntil }?.segment ?: 0
      known.segment - recentKnownSeg
    } else {
      0
    }
    val open = ArrayList<CleanTrackPoint>()
    for (pt in recent) {
      if (pt.timeMs > settledUntil) {
        open.add(if (shift != 0) pt.copy(segment = pt.segment + shift) else pt)
      }
    }

    if (raw.size - from > WalkTrackMath.LIVE_MAX) {
      val cutoffIdx = raw.size - WalkTrackMath.LIVE_OPEN
      val newCutoff = raw[cutoffIdx].timeMs
      val newlySettled = ArrayList<CleanTrackPoint>()
      val remainingOpen = ArrayList<CleanTrackPoint>()
      var prev = settledLast
      for (pt in open) {
        if (pt.timeMs <= newCutoff) {
          if (prev != null && pt.segment == prev.segment) {
            settledDistanceM += WalkTrackMath.haversineM(prev.lat, prev.lng, pt.lat, pt.lng)
          }
          prev = pt
          if (keepSettledList) newlySettled.add(pt)
        } else {
          remainingOpen.add(pt)
        }
      }
      settledLast = prev
      if (keepSettledList) {
        val nextSettled = ArrayList<CleanTrackPoint>(settled.size + newlySettled.size)
        nextSettled.addAll(settled)
        nextSettled.addAll(newlySettled)
        settled = nextSettled
      }
      settledUntil = newCutoff
      from = (raw.size - 2 * WalkTrackMath.LIVE_OPEN).coerceAtLeast(0)
      fromMs = raw[from].timeMs
      return remainingOpen
    }
    return open
  }

  fun update(raw: List<TrackFix>): List<CleanTrackPoint> {
    val open = computeOpen(raw, keepSettledList = true)
    val all = ArrayList<CleanTrackPoint>(settled.size + open.size)
    all.addAll(settled)
    all.addAll(open)
    return all
  }

  /**
   * O(1) bounded work per fix: smooths only the active window (<= LIVE_MAX) and adds
   * the open window's distance to `settledDistanceM` without copying or scanning `settled`.
   */
  fun distanceM(raw: List<TrackFix>): Double {
    val open = computeOpen(raw, keepSettledList = false)
    var dist = settledDistanceM
    var prev = settledLast
    for (pt in open) {
      if (prev != null && pt.segment == prev.segment) {
        dist += WalkTrackMath.haversineM(prev.lat, prev.lng, pt.lat, pt.lng)
      }
      prev = pt
    }
    return dist
  }
}

/**
 * Forward-only Kalman filter for real-time auto-pause and auto-resume decisions.
 * Keeps running while auto-paused so smoothed position and speed remain current.
 */
class ForwardMotionFilter {
  private var east: WalkTrackMath.Axis? = null
  private var north: WalkTrackMath.Axis? = null
  private var originLat: Double = 0.0
  private var originLng: Double = 0.0
  private var lastFix: TrackFix? = null
  private val recentFixes = ArrayDeque<TrackFix>()
  private val farFixes = ArrayList<TrackFix>()

  data class StepResult(
    val accepted: Boolean,
    val smoothedLat: Double,
    val smoothedLng: Double,
    val smoothedSpeedMps: Double,
    val moving: Boolean,
  )

  fun reset() {
    east = null
    north = null
    lastFix = null
    recentFixes.clear()
    farFixes.clear()
  }

  private fun startAt(fix: TrackFix, variance: Double) {
    originLat = fix.lat
    originLng = fix.lng
    east = WalkTrackMath.Axis(1).apply { begin(0.0, variance) }
    north = WalkTrackMath.Axis(1).apply { begin(0.0, variance) }
    lastFix = fix
    recentFixes.clear()
    recentFixes.addLast(fix)
    farFixes.clear()
  }

  fun rebuild(raw: List<TrackFix>) {
    reset()
    var paused = true
    for (pt in raw) {
      if (pt.paused) {
        paused = true
        continue
      }
      if (paused) {
        reset()
        paused = false
      }
      step(pt)
    }
  }

  fun smoothedPosition(): Pair<Double, Double>? {
    val e = east ?: return null
    val n = north ?: return null
    val northM = WalkTrackMath.DEG_TO_RAD * WalkTrackMath.EARTH_RADIUS_M
    val eastM = northM * maxOf(0.01, cos(originLat * WalkTrackMath.DEG_TO_RAD))
    return (originLat + n.x / northM) to (originLng + e.x / eastM)
  }

  fun step(fix: TrackFix): StepResult {
    if (!fix.lat.isFinite() || !fix.lng.isFinite()) {
      return StepResult(false, fix.lat, fix.lng, 0.0, false)
    }
    val acc = fix.accuracyM?.takeIf { it.isFinite() } ?: WalkTrackMath.UNKNOWN_ACCURACY_M
    if (acc > WalkTrackMath.MAX_ACCURACY_M) {
      return StepResult(false, fix.lat, fix.lng, 0.0, false)
    }

    val prev = lastFix
    val sigma = maxOf(WalkTrackMath.BEST_ACCURACY_M, acc) / WalkTrackMath.RADIUS_TO_SIGMA
    val variance = sigma * sigma * WalkTrackMath.SHARED_ERROR

    if (east == null || prev == null || fix.timeMs - prev.timeMs > WalkTrackMath.MAX_SEGMENT_GAP_MS) {
      startAt(fix, variance)
      return StepResult(true, fix.lat, fix.lng, 0.0, true)
    }

    val dt = (fix.timeMs - prev.timeMs) / 1000.0
    if (dt <= 0.0) {
      return StepResult(false, fix.lat, fix.lng, 0.0, false)
    }
    if (!WalkTrackMath.follows(prev, fix)) {
      if (!WalkTrackMath.isRidingWith(farFixes, fix)) return StepResult(false, fix.lat, fix.lng, 0.0, false)
      startAt(fix, variance)
      return StepResult(true, fix.lat, fix.lng, WalkTrackMath.RIDE_MPS, true)
    }

    farFixes.clear()
    lastFix = fix
    recentFixes.addLast(fix)
    while (recentFixes.size > 1 && recentFixes.first().timeMs < fix.timeMs - WalkTrackMath.STILL_CHECK_MS) {
      recentFixes.removeFirst()
    }

    val northM = WalkTrackMath.DEG_TO_RAD * WalkTrackMath.EARTH_RADIUS_M
    val eastM = northM * maxOf(0.01, cos(originLat * WalkTrackMath.DEG_TO_RAD))
    val oldest = recentFixes.first()
    val dtLookbackSec = (fix.timeMs - oldest.timeMs) / 1000.0
    val movedLookback = hypot((fix.lng - oldest.lng) * eastM, (fix.lat - oldest.lat) * northM)
    val walkedLookback = maxOf(WalkTrackMath.STILL_CHECK_MPS * dtLookbackSec, WalkTrackMath.STILL_CHECK_RADII * acc)
    val clearlyWalking = dtLookbackSec > 0.0 && movedLookback > walkedLookback

    val e = east!!
    val n = north!!
    val agility = WalkTrackMath.agilityOf(e, n)
    e.predict(0, dt, agility)
    n.predict(0, dt, agility)
    e.seePosition((fix.lng - originLng) * eastM, variance)
    n.seePosition((fix.lat - originLat) * northM, variance)
    if (fix.speedMps != null && fix.speedMps >= 0.0 && fix.speedMps < WalkTrackMath.STILL_SPEED_MPS && !clearlyWalking) {
      e.seeStill()
      n.seeStill()
    }

    val smoothSpeed = hypot(e.v, n.v)
    val moving =
      clearlyWalking ||
        (smoothSpeed >= WalkTrackMath.DRIFT_SPEED_MPS &&
          (fix.speedMps == null || fix.speedMps >= WalkTrackMath.STILL_SPEED_MPS))
    val smoothLat = originLat + n.x / northM
    val smoothLng = originLng + e.x / eastM
    return StepResult(true, smoothLat, smoothLng, smoothSpeed, moving)
  }

  /** Checks whether a fix should resume from auto-pause using the spec rule. */
  fun shouldResumeFromAutoPause(
    step: StepResult,
    reportedSpeedMps: Double?,
    accuracyM: Double?,
    pauseAnchorLat: Double,
    pauseAnchorLng: Double,
  ): Boolean {
    val acc = accuracyM?.takeIf { it.isFinite() } ?: WalkTrackMath.UNKNOWN_ACCURACY_M
    if (reportedSpeedMps != null && reportedSpeedMps >= 0.6 && acc <= 20.0) return true
    if (!step.moving) return false
    val distM = WalkTrackMath.haversineM(pauseAnchorLat, pauseAnchorLng, step.smoothedLat, step.smoothedLng)
    return distM > maxOf(8.0, acc * 0.6)
  }
}
