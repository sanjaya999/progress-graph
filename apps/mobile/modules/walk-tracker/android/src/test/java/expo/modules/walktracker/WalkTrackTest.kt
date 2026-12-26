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
}
