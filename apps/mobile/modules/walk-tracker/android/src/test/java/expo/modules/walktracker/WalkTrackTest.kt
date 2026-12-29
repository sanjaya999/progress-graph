package expo.modules.walktracker

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs

class WalkTrackTest {
  private fun loadFixtures(): JSONObject {
    val stream = javaClass.classLoader!!.getResourceAsStream("walk_fixtures.json")
      ?: error("walk_fixtures.json not found on test classpath")
    return JSONObject(stream.bufferedReader().use { it.readText() })
  }

  private fun parseRaw(track: JSONObject): List<TrackFix> {
    val arr = track.getJSONArray("raw")
    val out = ArrayList<TrackFix>(arr.length())
    for (i in 0 until arr.length()) {
      val o = arr.getJSONObject(i)
      out.add(
        TrackFix(
          lat = o.getDouble("lat"),
          lng = o.getDouble("lng"),
          timeMs = o.getLong("timeMs"),
          altitudeM = if (o.has("altitudeM") && !o.isNull("altitudeM")) o.getDouble("altitudeM") else null,
          accuracyM = if (o.has("accuracyM") && !o.isNull("accuracyM")) o.getDouble("accuracyM") else null,
          speedMps = if (o.has("speedMps") && !o.isNull("speedMps")) o.getDouble("speedMps") else null,
          paused = o.optBoolean("paused", false),
        ),
      )
    }
    return out
  }

  private fun assertMatchesWithinOnePercent(name: String, expected: Double, actual: Double) {
    if (expected < 1.0) {
      assertTrue("$name: expected ~$expected m, got $actual m", abs(actual - expected) <= 1.0)
    } else {
      val relErr = abs(actual - expected) / expected
      assertTrue(
        "$name: expected $expected m, got $actual m (error ${(relErr * 100.0)}% > 1%)",
        relErr <= 0.01,
      )
    }
  }

  @Test
  fun kotlinCleanTrackAndLiveSmootherMatchTypeScriptFixturesWithinOnePercent() {
    val fixtures = loadFixtures()
    val names = listOf(
      "straight",
      "noisy_8m",
      "noisy_18m_no_speed",
      "still_with_speed",
      "still_no_speed",
      "with_pause",
      "walk_speed_zero",
    )

    for (name in names) {
      val entry = fixtures.getJSONObject(name)
      val raw = parseRaw(entry)
      val expectedDist = entry.getDouble("expectedDistanceM")
      val expectedLiveDist = entry.getDouble("expectedLiveDistanceM")
      val expectedCount = entry.getInt("expectedCount")

      val cleaned = WalkTrackMath.cleanTrack(raw)
      val actualDist = WalkTrackMath.trackDistanceM(cleaned)
      assertEquals("$name cleaned point count", expectedCount, cleaned.size)
      assertMatchesWithinOnePercent("$name cleanTrack", expectedDist, actualDist)

      // Exercise LiveTrackSmoother incrementally (crossing LIVE_MAX=900 on 1200-pt tracks).
      val live = LiveTrackSmoother()
      var liveDist = 0.0
      var i = 50
      while (i < raw.size) {
        liveDist = live.distanceM(raw.subList(0, i))
        i += 50
      }
      liveDist = live.distanceM(raw)
      assertMatchesWithinOnePercent("$name LiveTrackSmoother", expectedLiveDist, liveDist)
    }
  }

  @Test
  fun processDeathRebuildDoesNotJumpDistance() {
    val fixtures = loadFixtures()
    val raw = parseRaw(fixtures.getJSONObject("straight"))
    val splitIdx = 950 // > LIVE_MAX so settled window is active before kill

    val continuous = LiveTrackSmoother()
    val distBeforeKill = continuous.distanceM(raw.subList(0, splitIdx))

    // Simulate process death: brand new smoother + forward filter rebuilt from stored raw points.
    val rebuiltLive = LiveTrackSmoother()
    val distOnRecovery = rebuiltLive.distanceM(raw.subList(0, splitIdx))
    assertMatchesWithinOnePercent("rebuild at splitIdx", distBeforeKill, distOnRecovery)

    val rebuiltMotion = ForwardMotionFilter()
    rebuiltMotion.rebuild(raw.subList(0, splitIdx))
    for (i in splitIdx until raw.size) {
      val step = rebuiltMotion.step(raw[i])
      assertTrue("post-recovery fix $i should be accepted", step.accepted)
    }

    val distContinuousEnd = continuous.distanceM(raw)
    val distRebuiltEnd = rebuiltLive.distanceM(raw)
    assertMatchesWithinOnePercent("post-recovery total distance", distContinuousEnd, distRebuiltEnd)
  }

  @Test
  fun autoPauseFilterKeepsRunningWhilePausedAndResumesOnRealMovement() {
    val filter = ForwardMotionFilter()
    val baseLat = 40.7812
    val baseLng = -73.9665
    val t0 = 1_750_000_000_000L
    val northM = WalkTrackMath.DEG_TO_RAD * WalkTrackMath.EARTH_RADIUS_M

    // Walk 20 seconds north at 1.3 m/s.
    var lastStep: ForwardMotionFilter.StepResult? = null
    for (s in 0 until 20) {
      lastStep = filter.step(
        TrackFix(
          lat = baseLat + (s * 1.3) / northM,
          lng = baseLng,
          timeMs = t0 + s * 1000L,
          accuracyM = 8.0,
          speedMps = 1.3,
        ),
      )
    }
    assertTrue(lastStep!!.moving)

    // Stand still for 25 seconds (reported speed = 0) -> filter must report not moving.
    val stopY = 19 * 1.3
    for (s in 20 until 45) {
      lastStep = filter.step(
        TrackFix(
          lat = baseLat + stopY / northM,
          lng = baseLng,
          timeMs = t0 + s * 1000L,
          accuracyM = 10.0,
          speedMps = 0.0,
        ),
      )
    }
    assertFalse("standing still must not be moving", lastStep!!.moving)

    // Auto-paused anchor recorded here; small 3 m drift must NOT resume.
    val (anchorLat, anchorLng) = filter.smoothedPosition()!!
    val driftStep = filter.step(
      TrackFix(
        lat = baseLat + (stopY + 3.0) / northM,
        lng = baseLng,
        timeMs = t0 + 46_000L,
        accuracyM = 15.0,
        speedMps = null,
      ),
    )
    assertFalse(
      "3 m drift must not resume from auto-pause",
      filter.shouldResumeFromAutoPause(driftStep, null, 15.0, anchorLat, anchorLng),
    )

    // Keep feeding fixes while auto-paused as user resumes walking north (> 8 m from anchor, no reported speed).
    var resumed = false
    for (s in 47 until 65) {
      val y = stopY + (s - 46) * 1.4
      val st = filter.step(
        TrackFix(
          lat = baseLat + y / northM,
          lng = baseLng,
          timeMs = t0 + s * 1000L,
          accuracyM = 10.0,
          speedMps = null,
        ),
      )
      if (filter.shouldResumeFromAutoPause(st, null, 10.0, anchorLat, anchorLng)) {
        resumed = true
        break
      }
    }
    assertTrue("walking away from pause anchor must resume even without reported speed", resumed)
  }

  @Test
  fun autoPauseFilterTreatsAlwaysZeroSpeedPhoneAsWalkingWhenClearlyMoving() {
    val filter = ForwardMotionFilter()
    val baseLat = 40.7812
    val baseLng = -73.9665
    val t0 = 1_750_000_000_000L
    val northM = WalkTrackMath.DEG_TO_RAD * WalkTrackMath.EARTH_RADIUS_M

    // Walk 30 seconds north at 1.3 m/s while the phone always reports speedMps = 0.0.
    var movingCount = 0
    for (s in 0 until 30) {
      val st = filter.step(
        TrackFix(
          lat = baseLat + (s * 1.3) / northM,
          lng = baseLng,
          timeMs = t0 + s * 1000L,
          accuracyM = 6.0,
          speedMps = 0.0,
        ),
      )
      if (s >= 15 && st.moving) movingCount++
    }
    assertTrue("phone reporting speed=0 while walking must be detected as moving", movingCount >= 10)
  }

  @Test
  fun upgradeFromV1_1_74FormatRecoversDistanceTimeAndRoute() {
    // Exact JSON written by android-v1.1.74 (runtime 1.1.30): no `lastTickElapsedMs` field.
    val oldMetaJson = """
      {
        "id": "11111111-2222-4333-8444-555555555555",
        "accountId": "acct_v174",
        "startedAt": 1750000000000,
        "status": "recording",
        "autoPauseEnabled": true,
        "notificationUrl": "progressgraph:///walk/record",
        "steps": 1420,
        "distanceM": 980.5,
        "movingMs": 720000,
        "lastTickMs": 1750000720000,
        "lastAccuracyM": 6.5
      }
    """.trimIndent()
    val meta = ActiveWalkMeta.fromJson(JSONObject(oldMetaJson))
    assertEquals("11111111-2222-4333-8444-555555555555", meta.id)
    assertEquals(720_000L, meta.movingMs)
    assertEquals(1420, meta.steps)
    assertEquals(null, meta.lastTickElapsedMs)

    // Exact JSONL lines written by android-v1.1.74, including a pause break and a truncated trailing line.
    val northM = WalkTrackMath.DEG_TO_RAD * WalkTrackMath.EARTH_RADIUS_M
    val lines = ArrayList<String>()
    val t0 = 1_750_000_000_000L
    for (i in 0 until 200) {
      val lat = 40.7812 + (i * 2.0) / northM
      lines.add("""{"lat":$lat,"lng":-73.9665,"timeMs":${t0 + i * 1500L},"altitudeM":25.0,"accuracyM":6.0,"speedMps":1.33}""")
    }
    // Pause break line written by v1.1.74
    val pauseLat = 40.7812 + (199 * 2.0) / northM
    lines.add("""{"lat":$pauseLat,"lng":-73.9665,"timeMs":${t0 + 200 * 1500L},"altitudeM":25.0,"accuracyM":6.0,"speedMps":0.0,"paused":true}""")
    for (i in 201 until 350) {
      val lat = 40.7812 + ((i - 1) * 2.0) / northM
      lines.add("""{"lat":$lat,"lng":-73.9665,"timeMs":${t0 + i * 1500L + 60_000L},"altitudeM":25.0,"accuracyM":6.0,"speedMps":1.33}""")
    }
    // Simulated truncated line from mid-update kill (must be skipped cleanly).
    lines.add("""{"lat":40.789,"lng":-73.9665,"timeMs":""")

    val rawPoints = ArrayList<RawPoint>()
    for (line in lines) {
      try {
        rawPoints.add(RawPoint.fromJson(JSONObject(line)))
      } catch (_: Exception) {
        // Matches WalkStorage.readPoints skipping truncated trailing line.
      }
    }
    assertEquals(350, rawPoints.size)
    val fixes = rawPoints.map {
      TrackFix(it.lat, it.lng, it.timeMs, it.altitudeM, it.accuracyM?.toDouble(), it.speedMps?.toDouble(), it.paused)
    }.toMutableList()

    val smoother = LiveTrackSmoother()
    val recoveredDist = smoother.distanceM(fixes)
    val expectedBefore = WalkTrackMath.trackDistanceM(WalkTrackMath.cleanTrack(fixes))
    assertMatchesWithinOnePercent("v1.1.74 upgrade recovered distance", expectedBefore, recoveredDist)
    assertTrue("recovered distance should be ~696 m, got $recoveredDist", recoveredDist in 650.0..730.0)

    // Continue recording 50 more fixes on the upgraded APK -> no distance jump.
    val motion = ForwardMotionFilter().apply { rebuild(fixes) }
    for (i in 350 until 400) {
      val lat = 40.7812 + ((i - 1) * 2.0) / northM
      val fix = TrackFix(lat, -73.9665, t0 + i * 1500L + 60_000L, 25.0, 6.0, 1.33, false)
      assertTrue(motion.step(fix).accepted)
      fixes.add(fix)
    }
    val afterUpgradeDist = smoother.distanceM(fixes)
    val expectedAfter = WalkTrackMath.trackDistanceM(WalkTrackMath.cleanTrack(fixes))
    assertMatchesWithinOnePercent("post-upgrade total distance", expectedAfter, afterUpgradeDist)
    assertTrue("post-upgrade distance should grow by ~100 m", afterUpgradeDist - recoveredDist in 85.0..115.0)
  }

  @Test
  fun benchmarkFourHourAndTenHourWalks() {
    val northM = WalkTrackMath.DEG_TO_RAD * WalkTrackMath.EARTH_RADIUS_M
    val t0 = 1_750_000_000_000L
    for (hours in listOf(4, 10)) {
      val count = hours * 2400 // 1.5 s cadence: 9,600 (4h) and 24,000 (10h)
      val allFixes = ArrayList<TrackFix>(count)
      for (i in 0 until count) {
        val lat = 40.7812 + (i * 2.1) / northM
        val lng = -73.9665 + kotlin.math.sin(i / 40.0) * 0.0001
        allFixes.add(TrackFix(lat, lng, t0 + i * 1500L, 25.0 + (i % 100) * 0.1, 6.0, 1.4, false))
      }

      val live = LiveTrackSmoother()
      val motion = ForwardMotionFilter()
      val stream = ArrayList<TrackFix>(count)
      // Sample live.distanceM every 20 fixes (and last 50 fixes individually) to measure steady-state O(1) cost.
      val tStart = System.nanoTime()
      var liveCalls = 0
      var liveDist = 0.0
      for (i in 0 until count) {
        val f = allFixes[i]
        motion.step(f)
        stream.add(f)
        if (i % 20 == 19 || i >= count - 50) {
          liveDist = live.distanceM(stream)
          liveCalls++
        }
      }
      val liveTotalMs = (System.nanoTime() - tStart) / 1_000_000.0
      val msPerLiveCall = liveTotalMs / liveCalls

      val tClean0 = System.nanoTime()
      val savedDist = WalkTrackMath.trackDistanceM(WalkTrackMath.cleanTrack(allFixes))
      val cleanMs = (System.nanoTime() - tClean0) / 1_000_000.0

      val relErr = abs(liveDist - savedDist) / savedDist
      println(
        "JVM ${hours}h ($count fixes): liveDist=${"%.1f".format(liveDist)}m, savedDist=${"%.1f".format(savedDist)}m, " +
          "diff=${"%.4f".format(relErr * 100)}%, liveAvg=${"%.3f".format(msPerLiveCall)}ms/fix ($liveCalls calls), " +
          "fullClean=${"%.1f".format(cleanMs)}ms",
      )
      assertTrue("${hours}h live vs saved diff ${(relErr * 100)}% > 0.5%", relErr <= 0.005)
      assertTrue("${hours}h liveAvg ${msPerLiveCall}ms/fix too slow", msPerLiveCall < 15.0)
    }
  }

  /** Streets of 450 and 300 m with right-angled corners, and a red light at every third one. */
  private fun cityRide(topMps: Double, reportsSpeed: Boolean, lightSec: Int): Pair<List<TrackFix>, Double> {
    val northM = WalkTrackMath.DEG_TO_RAD * WalkTrackMath.EARTH_RADIUS_M
    val eastM = northM * kotlin.math.cos(40.7812 * WalkTrackMath.DEG_TO_RAD)
    val out = ArrayList<TrackFix>()
    var x = 0.0
    var y = 0.0
    var heading = 0.0
    var mps = 0.0
    var sec = 0
    var truthM = 0.0
    for (street in 0 until 24) {
      val length = if (street % 4 < 2) 450.0 else 300.0
      val stops = street % 3 == 2
      var along = 0.0
      while (along < length) {
        val left = length - along
        mps = minOf(mps + 1.5, topMps, kotlin.math.sqrt(4.0 * left) + if (stops) 0.0 else 4.0).coerceAtLeast(0.5)
        val step = minOf(mps, left)
        along += step
        truthM += step
        x += kotlin.math.cos(heading) * step
        y += kotlin.math.sin(heading) * step
        sec++
        out.add(
          TrackFix(
            lat = 40.7812 + (y + 3.0 * kotlin.math.sin(sec / 23.0)) / northM,
            lng = -73.9665 + (x + 3.0 * kotlin.math.cos(sec / 31.0)) / eastM,
            timeMs = 1_750_000_000_000L + sec * 1000L,
            accuracyM = 6.0,
            speedMps = if (reportsSpeed) mps else null,
          ),
        )
      }
      if (stops) {
        mps = 0.0
        sec += lightSec
      }
      heading += (if (street % 4 < 2) 1 else -1) * Math.PI / 2.0
    }
    return out to truthM
  }

  @Test
  fun aRideIsOneWholeRouteAndNeverLooksIdle() {
    for (kmh in listOf(25, 40, 60, 90)) {
      for (reportsSpeed in listOf(true, false)) {
        for (lightSec in listOf(40, 150)) {
          val name = "$kmh km/h, speed $reportsSpeed, lights of $lightSec s"
          val (raw, truthM) = cityRide(kmh / 3.6, reportsSpeed, lightSec)
          val cleaned = WalkTrackMath.cleanTrack(raw)
          assertEquals("$name: pieces", 0, cleaned.last().segment)
          val dist = WalkTrackMath.trackDistanceM(cleaned)
          assertTrue("$name: $dist of $truthM m", abs(dist - truthM) < truthM * 0.06)

          val live = LiveTrackSmoother()
          val stream = ArrayList<TrackFix>()
          val motion = ForwardMotionFilter()
          var lastMovingMs = raw.first().timeMs
          var prevMs = lastMovingMs
          for (fix in raw) {
            stream.add(fix)
            if (stream.size % 10 == 0) live.distanceM(stream)
            // The light itself may auto-pause; the ride after it must not.
            if (fix.timeMs - prevMs > 5_000L) lastMovingMs = fix.timeMs
            prevMs = fix.timeMs
            if (motion.step(fix).moving) lastMovingMs = fix.timeMs
            assertTrue("$name: idle for ${fix.timeMs - lastMovingMs} ms", fix.timeMs - lastMovingMs < 15_000L)
          }
          assertTrue("$name: live", abs(live.distanceM(stream) - dist) < dist * 0.01)
        }
      }
    }
  }

  @Test
  fun aFastRideResumesFromAutoPause() {
    val northM = WalkTrackMath.DEG_TO_RAD * WalkTrackMath.EARTH_RADIUS_M
    for (speed in listOf(16.0, null)) {
      val motion = ForwardMotionFilter()
      val t0 = 1_750_000_000_000L
      for (s in 0 until 30) motion.step(TrackFix(40.7812, -73.9665, t0 + s * 1000L, accuracyM = 8.0, speedMps = if (speed == null) null else 0.0))
      val (lat, lng) = motion.smoothedPosition()!!
      // Already at 58 km/h when the first fix arrives.
      val resumedAfter = (1..30).first { s ->
        val step = motion.step(TrackFix(40.7812 + s * 16.0 / northM, -73.9665, t0 + (29 + s) * 1000L, accuracyM = 8.0, speedMps = speed))
        step.accepted && motion.shouldResumeFromAutoPause(step, speed, 8.0, lat, lng)
      }
      assertTrue("speed $speed: resumed after $resumedAfter s", resumedAfter <= if (speed == null) 14 else 1)
    }
  }

  @Test
  fun lostGpsIsAStraightLineAndOnlyAPauseByHandBreaksTheRoute() {
    val northM = WalkTrackMath.DEG_TO_RAD * WalkTrackMath.EARTH_RADIUS_M
    val t0 = 1_750_000_000_000L
    fun walk(fromM: Double, fromSec: Int) = (0 until 60).map { s ->
      TrackFix(40.7812 + (fromM + s * 1.4) / northM, -73.9665, t0 + (fromSec + s) * 1000L, accuracyM = 6.0, speedMps = 1.4)
    }
    val lost = WalkTrackMath.cleanTrack(walk(0.0, 0) + walk(500.0, 400))
    assertEquals(0, lost.last().segment)
    assertTrue(abs(WalkTrackMath.trackDistanceM(lost) - 582.0) < 10.0)

    val first = walk(0.0, 0)
    val paused = WalkTrackMath.cleanTrack(first + first.last().copy(paused = true) + walk(500.0, 400))
    assertEquals(1, paused.last().segment)
    assertTrue(abs(WalkTrackMath.trackDistanceM(paused) - 164.0) < 10.0)

    // Most of a long auto-pause was a stop, and all of a tunnel was not.
    assertEquals(12_000L, WalkTrackMath.movingMsFor(12.0, 60_000L))
    assertEquals(90_000L, WalkTrackMath.movingMsFor(1_800.0, 90_000L))
  }

  @Test
  fun theStepCounterSurvivesACloseOfTheApp() {
    val meta = ActiveWalkMeta("w", "a", 1L, "recording", true, "", 1_200, 900.0, 600_000L, 2L, 5f, 3L, 48_210f)
    assertEquals(meta, ActiveWalkMeta.fromJson(JSONObject(meta.toJson().toString())))
  }

  @Test
  fun aLateStepReadingIsNotARestart() {
    val readAt = 1_000_000L
    assertTrue(isLateStepReading(current = 5_990, previous = 6_000, bootMs = 100_000, previousMs = readAt))
    // Restarted after the last reading, also with nearly as many steps as before.
    assertFalse(isLateStepReading(current = 20, previous = 6_000, bootMs = readAt + 30_000, previousMs = readAt))
    assertFalse(isLateStepReading(current = 5_990, previous = 6_000, bootMs = readAt + 30_000, previousMs = readAt))
    // The clock was set back after a restart.
    assertFalse(isLateStepReading(current = 20, previous = 6_000, bootMs = 100_000, previousMs = readAt))
    assertFalse(isLateStepReading(current = 6_000, previous = 6_000, bootMs = 100_000, previousMs = readAt))
  }
}
