package expo.modules.walktracker

import android.Manifest
import android.annotation.SuppressLint
import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import java.util.Locale
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Foreground service (`foregroundServiceType="location"`) that records GPS points
 * and steps while the screen is off or the app is in the background.
 *
 * - Uses FusedLocationProviderClient when Play Services are available, falling
 *   back to Android's LocationManager otherwise.
 * - Batches GPS fixes up to 5 s while the screen is off (`maxUpdateDelayMillis`),
 *   slows location requests to 5 s while auto-paused, and stops GPS + step sensor
 *   completely while manually paused.
 * - Holds a partial wake lock while someone moves. Without it some phones sleep
 *   with the screen off and hold GPS and steps back for minutes.
 * - Batches step sensor events (`maxReportLatencyUs = 5 s`) and disk writes
 *   (every 5 s or 5 points, flushed immediately on pause/stop/destroy), and skips
 *   periodic notification updates while the screen is off.
 * - Uses each location's own `elapsedRealtimeNanos` timestamp in order.
 * - Only a pause by hand breaks the route. Auto-pause stops the moving clock, and a stretch without
 *   GPS becomes a straight line that counts.
 * - Emits only incremental point deltas to JS, and emits nothing in the background.
 * - When Android closes the app during a walk, it starts this service again without an
 *   intent. Android gives no location to a service started in the background, so the
 *   walk waits in storage and a notification says that it stopped.
 */
class WalkRecordingService : Service(), SensorEventListener {
  private enum class LocationMode { STOPPED, LIVE, SCREEN_OFF, AUTO_PAUSED }

  private val handler = Handler(Looper.getMainLooper())
  private var fusedClient: FusedLocationProviderClient? = null
  private var fusedCallback: LocationCallback? = null
  private var locationManager: LocationManager? = null
  private var legacyListener: LocationListener? = null
  private var currentLocationMode: LocationMode = LocationMode.STOPPED
  private var sensorManager: SensorManager? = null
  private var stepSensor: Sensor? = null
  private var isScreenInteractive: Boolean = true
  private var screenReceiverRegistered: Boolean = false
  private var usingGpsFallback: Boolean = false
  private var storageFull: Boolean = false

  private var meta: ActiveWalkMeta? = null
  @Volatile private var stopping: Boolean = false
  private val points = ArrayList<RawPoint>()
  private val pendingDiskPoints = ArrayList<RawPoint>()
  private val trackFixes = ArrayList<TrackFix>()
  private val liveSmoother = LiveTrackSmoother()
  private val motionFilter = ForwardMotionFilter()
  private var lastAcceptedLoc: Location? = null
  private var walkStartWallMs: Long = 0L
  private var walkStartElapsedMs: Long = 0L
  private var lastTickElapsedMs: Long = 0L
  private var lastMovingElapsedMs: Long = 0L
  /** Moving time at `lastMovingElapsedMs`. What was counted since then goes when the walk auto-pauses. */
  private var movingMsAtLastMove: Long = 0L
  private var pauseAnchorLatLng: Pair<Double, Double>? = null
  private var initialStepCounter: Float? = null
  private var lastStepCounter: Float? = null
  private var stepsAtStartOfWalk: Int = 0
  private var stepsWhileAutoPaused: Int = 0
  private var lastNotifyElapsedMs: Long = 0L
  private var lastMetaSaveElapsedMs: Long = 0L
  private var lastPointFlushElapsedMs: Long = 0L
  private var lastEmittedPointCount: Int = 0
  private var tickDueElapsedMs: Long = 0L
  private var stepFetchLock: PowerManager.WakeLock? = null
  private var recordingLock: PowerManager.WakeLock? = null
  /** Where the walk was when Android closed the app, and for how long, until the next fix says how far it got. */
  private var closedAt: Pair<Double, Double>? = null
  private var closedForMs: Long = 0L

  private val ticker = object : Runnable {
    override fun run() {
      if (onTick()) scheduleTicker() else postTick(STEP_FETCH_MS)
    }
  }

  private val screenReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      when (intent?.action) {
        Intent.ACTION_SCREEN_OFF -> {
          isScreenInteractive = false
          val current = meta ?: return
          if (current.status == "recording") {
            configureLocationUpdates(LocationMode.SCREEN_OFF)
          }
          scheduleTicker()
        }
        Intent.ACTION_SCREEN_ON -> {
          isScreenInteractive = true
          val current = meta ?: return
          if (current.status == "recording") {
            configureLocationUpdates(LocationMode.LIVE)
          }
          if (current.status == "recording" || current.status == "auto_paused") {
            ticker.run()
          }
          updateNotification(force = true)
        }
      }
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    ensureChannel()
    val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
    isScreenInteractive = pm.isInteractive
    val filter = IntentFilter().apply {
      addAction(Intent.ACTION_SCREEN_ON)
      addAction(Intent.ACTION_SCREEN_OFF)
    }
    ContextCompat.registerReceiver(this, screenReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
    screenReceiverRegistered = true
    instance = this
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    flushPendingPoints(force = true)
    meta?.let { saveMetaThrottled(it, force = true) }
    super.onTaskRemoved(rootIntent)
  }

  override fun onDestroy() {
    handler.removeCallbacks(ticker)
    releaseStepFetchLock()
    releaseRecordingLock()
    flushPendingPoints(force = true)
    meta?.let { saveMetaThrottled(it, force = true) }
    stopLocationUpdates()
    stopStepSensor()
    if (screenReceiverRegistered) {
      try { unregisterReceiver(screenReceiver) } catch (_: Exception) {}
      screenReceiverRegistered = false
    }
    if (instance === this) instance = null
    super.onDestroy()
  }

  private fun releaseStepFetchLock() {
    try {
      if (stepFetchLock?.isHeld == true) {
        stepFetchLock?.release()
      }
    } catch (_: Exception) {
      // Already released or timed out.
    }
  }

  /** Renewed at every fix and tick. After ten minutes standing still, or when the recorder hangs, the phone may sleep. */
  private fun holdRecordingLock() {
    try {
      val lock = recordingLock ?: (getSystemService(Context.POWER_SERVICE) as PowerManager)
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ProgressGraph:Walk")
        .apply { setReferenceCounted(false) }
        .also { recordingLock = it }
      lock.acquire(RECORDING_LOCK_MS)
    } catch (_: Exception) {
      // Recording goes on as well as the phone lets it.
    }
  }

  private fun releaseRecordingLock() {
    try {
      if (recordingLock?.isHeld == true) recordingLock?.release()
    } catch (_: Exception) {
      // Already released or timed out.
    }
  }

  private fun scheduleTicker() {
    handler.removeCallbacks(ticker)
    val current = meta ?: return
    if (current.status == "paused" || current.status == "permission_lost") return
    if (current.status == "auto_paused" && !isScreenInteractive) return
    postTick(if (isScreenInteractive) SCREEN_ON_TICK_MS else SCREEN_OFF_TICK_MS)
  }

  private fun postTick(delayMs: Long) {
    handler.removeCallbacks(ticker)
    tickDueElapsedMs = SystemClock.elapsedRealtime() + delayMs
    handler.postDelayed(ticker, delayMs)
  }

  /**
   * A tick far past its time means the CPU slept, for example without a GPS signal.
   * Steps taken meanwhile still wait in the sensor, so they are fetched before anyone
   * is called idle. Keeps the CPU awake for that one second only.
   */
  private fun fetchStepsAfterSleep(): Boolean {
    val slept = tickDueElapsedMs > 0L && SystemClock.elapsedRealtime() - tickDueElapsedMs > LATE_TICK_MS
    if (!slept || stepSensor == null || sensorManager?.flush(this) != true) return false
    try {
      val lock = stepFetchLock ?: (getSystemService(Context.POWER_SERVICE) as PowerManager)
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ProgressGraph:WalkSteps")
        .apply { setReferenceCounted(false) }
        .also { stepFetchLock = it }
      lock.acquire(STEP_FETCH_MS + 1_000L)
    } catch (_: Exception) {
      // The check still runs, at the latest when the phone wakes again.
    }
    return true
  }

  private fun desiredRecordingLocationMode(): LocationMode =
    if (isScreenInteractive) LocationMode.LIVE else LocationMode.SCREEN_OFF

  private fun flushPendingPoints(force: Boolean = false) {
    val current = meta ?: return
    if (pendingDiskPoints.isEmpty()) return
    val elapsedNow = SystemClock.elapsedRealtime()
    if (!force && pendingDiskPoints.size < POINT_FLUSH_BATCH_SIZE && elapsedNow - lastPointFlushElapsedMs < POINT_FLUSH_INTERVAL_MS) {
      return
    }
    val batch = ArrayList(pendingDiskPoints)
    if (WalkStorage.appendPoints(this, current.accountId, batch)) {
      pendingDiskPoints.clear()
      lastPointFlushElapsedMs = elapsedNow
      if (storageFull) {
        storageFull = false
        updateNotification(force = true)
        emitDelta()
      }
    } else if (!storageFull) {
      storageFull = true
      updateNotification(force = true)
      emitDelta()
    }
  }

  private fun saveMetaThrottled(current: ActiveWalkMeta, force: Boolean = false) {
    val elapsedNow = SystemClock.elapsedRealtime()
    if (!force && elapsedNow - lastMetaSaveElapsedMs < META_SAVE_INTERVAL_MS) return
    lastMetaSaveElapsedMs = elapsedNow
    if (WalkStorage.saveMeta(this, current)) {
      if (storageFull && pendingDiskPoints.isEmpty()) {
        storageFull = false
        updateNotification(force = true)
        emitDelta()
      }
    } else if (!storageFull) {
      storageFull = true
      updateNotification(force = true)
      emitDelta()
    }
  }

  /**
   * Advances `movingMs` using monotonic `elapsedRealtime` so wall-clock or timezone
   * changes never freeze or inflate moving time. Gaps over 2 minutes are not counted.
   */
  private fun advanceMovingClock(elapsedNow: Long, wallNow: Long): ActiveWalkMeta? {
    val current = meta ?: return null
    if (current.status != "recording") return current
    val dt = if (lastTickElapsedMs > 0L) (elapsedNow - lastTickElapsedMs).coerceAtLeast(0L) else 0L
    val addMs = if (dt <= GAP_BREAK_MS) dt else 0L
    lastTickElapsedMs = elapsedNow
    val monotonicWallMs =
      if (walkStartElapsedMs > 0L) walkStartWallMs + (elapsedNow - walkStartElapsedMs).coerceAtLeast(0L)
      else wallNow
    val next = current.copy(
      movingMs = current.movingMs + addMs,
      lastTickMs = monotonicWallMs,
      lastTickElapsedMs = elapsedNow,
    )
    meta = next
    return next
  }

  private fun markMoving(elapsedNow: Long) {
    lastMovingElapsedMs = elapsedNow
    movingMsAtLastMove = meta?.movingMs ?: 0L
  }

  private fun locationTimeMs(loc: Location): Long {
    val elapsedNanos = loc.elapsedRealtimeNanos
    if (elapsedNanos > 0L && walkStartElapsedMs > 0L) {
      val locElapsedMs = elapsedNanos / 1_000_000L
      val deltaFromStart = locElapsedMs - walkStartElapsedMs
      if (deltaFromStart in -60_000L..86_400_000L * 7L) {
        return walkStartWallMs + deltaFromStart
      }
    }
    val nowWall = System.currentTimeMillis()
    if (elapsedNanos > 0L) {
      val ageMs = (SystemClock.elapsedRealtimeNanos() - elapsedNanos) / 1_000_000L
      if (ageMs in -5_000L..86_400_000L) return nowWall - ageMs
    }
    return if (loc.time > 0L) loc.time else nowWall
  }

  private fun isFreshLastLocation(loc: Location): Boolean {
    val elapsedNanos = loc.elapsedRealtimeNanos
    if (elapsedNanos > 0L) {
      val ageNanos = SystemClock.elapsedRealtimeNanos() - elapsedNanos
      return ageNanos in 0L..MAX_LAST_LOCATION_AGE_NANOS
    }
    val ageMs = System.currentTimeMillis() - loc.time
    return ageMs in 0L..10_000L
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent == null && meta == null) {
      WalkStorage.findInterrupted(this)?.let { notifyInterrupted(it) }
      stopSelf()
      return START_NOT_STICKY
    }
    when (intent?.action) {
      ACTION_START -> {
        val id = intent.getStringExtra(EXTRA_ID) ?: return START_NOT_STICKY
        val accountId = intent.getStringExtra(EXTRA_ACCOUNT_ID) ?: return START_NOT_STICKY
        val autoPause = intent.getBooleanExtra(EXTRA_AUTO_PAUSE, true)
        val url = intent.getStringExtra(EXTRA_URL) ?: ""
        startWalk(id, accountId, autoPause, url)
      }
      ACTION_PAUSE -> setPaused(manual = true)
      ACTION_RESUME -> setResumed()
      ACTION_AUTO_PAUSE -> {
        val enabled = intent.getBooleanExtra(EXTRA_AUTO_PAUSE, true)
        meta?.let { current ->
          meta = current.copy(autoPauseEnabled = enabled)
          saveMetaThrottled(meta!!, force = true)
          emitDelta()
        }
      }
      ACTION_STOP -> {
        val clear = intent.getBooleanExtra(EXTRA_CLEAR, false)
        stopWalk(clear)
      }
    }
    return if (meta != null) START_STICKY else START_NOT_STICKY
  }

  private fun startWalk(id: String, accountId: String, autoPause: Boolean, url: String) {
    stopping = false
    // Idempotent: if already running this exact walk, just emit a delta.
    val running = meta
    if (running != null && running.id == id && running.accountId == accountId && (fusedCallback != null || legacyListener != null)) {
      emitDelta()
      return
    }
    val existing = WalkStorage.readMeta(this, accountId)
    val now = System.currentTimeMillis()
    val elapsedNow = SystemClock.elapsedRealtime()
    points.clear()
    pendingDiskPoints.clear()
    trackFixes.clear()
    liveSmoother.reset()
    motionFilter.reset()
    lastEmittedPointCount = 0
    lastPointFlushElapsedMs = elapsedNow
    lastMetaSaveElapsedMs = 0L
    lastNotifyElapsedMs = 0L
    tickDueElapsedMs = 0L
    closedAt = null
    var recoveredStepCounter: Float? = null
    if (existing != null && existing.id == id) {
      // Resuming a recovered walk after process death or reboot.
      points.addAll(WalkStorage.readPoints(this, accountId))
      for (pt in points) {
        trackFixes.add(
          TrackFix(
            lat = pt.lat,
            lng = pt.lng,
            timeMs = pt.timeMs,
            altitudeM = pt.altitudeM,
            accuracyM = pt.accuracyM?.toDouble(),
            speedMps = pt.speedMps?.toDouble(),
            paused = pt.paused,
          ),
        )
      }
      val bootTimeMs = now - elapsedNow
      val sameBoot =
        existing.lastTickElapsedMs != null &&
          elapsedNow >= existing.lastTickElapsedMs &&
          bootTimeMs <= existing.lastTickMs + 5_000L
      val gapMs = if (sameBoot) {
        (elapsedNow - existing.lastTickElapsedMs!!).coerceAtLeast(0L)
      } else {
        (now - existing.lastTickMs).coerceAtLeast(0L)
      }
      val recoveredMovingMs =
        if (existing.status == "recording" && gapMs <= GAP_BREAK_MS) existing.movingMs + gapMs
        else existing.movingMs

      walkStartWallMs = existing.startedAt
      walkStartElapsedMs = elapsedNow - ((existing.lastTickMs - existing.startedAt).coerceAtLeast(0L) + gapMs)
      lastTickElapsedMs = elapsedNow

      lastAcceptedLoc = points.lastOrNull { !it.paused }?.let { pt ->
        Location("recovered").apply {
          latitude = pt.lat
          longitude = pt.lng
          time = pt.timeMs
        }
      }
      val last = points.lastOrNull()
      if (gapMs in (GAP_BREAK_MS + 1)..CLOSED_BREAK_MS && last != null && !last.paused) {
        closedAt = last.lat to last.lng
        closedForMs = gapMs
      }
      val counter = existing.stepCounter
      if (sameBoot && gapMs <= CLOSED_BREAK_MS && counter != null) recoveredStepCounter = counter
      // Closed for this long, the walk may have ended somewhere else, so the route breaks here.
      if (gapMs > CLOSED_BREAK_MS && points.isNotEmpty() && !points.last().paused) {
        val prev = points.last()
        val breakPt = RawPoint(
          lat = prev.lat,
          lng = prev.lng,
          timeMs = existing.lastTickMs.coerceAtLeast(prev.timeMs),
          altitudeM = prev.altitudeM,
          accuracyM = prev.accuracyM,
          speedMps = 0f,
          paused = true,
        )
        points.add(breakPt)
        trackFixes.add(
          TrackFix(
            lat = breakPt.lat,
            lng = breakPt.lng,
            timeMs = breakPt.timeMs,
            altitudeM = breakPt.altitudeM,
            accuracyM = breakPt.accuracyM?.toDouble(),
            speedMps = 0.0,
            paused = true,
          ),
        )
        WalkStorage.appendPoint(this, accountId, breakPt)
      }

      // Rebuild both filters from stored points so notification distance matches cleanly and never jumps.
      val recoveredDistanceM = liveSmoother.distanceM(trackFixes)
      motionFilter.rebuild(trackFixes)

      val recoveredWallNow = walkStartWallMs + (elapsedNow - walkStartElapsedMs).coerceAtLeast(0L)
      meta = existing.copy(
        status = "recording",
        autoPauseEnabled = autoPause,
        notificationUrl = url.ifBlank { existing.notificationUrl },
        distanceM = recoveredDistanceM,
        movingMs = recoveredMovingMs,
        lastTickMs = recoveredWallNow,
        lastTickElapsedMs = elapsedNow,
      )
      stepsAtStartOfWalk = existing.steps
    } else {
      WalkStorage.clearActive(this, accountId)
      walkStartWallMs = now
      walkStartElapsedMs = elapsedNow
      lastTickElapsedMs = elapsedNow
      meta = ActiveWalkMeta(
        id = id,
        accountId = accountId,
        startedAt = now,
        status = "recording",
        autoPauseEnabled = autoPause,
        notificationUrl = url,
        steps = 0,
        distanceM = 0.0,
        movingMs = 0L,
        lastTickMs = now,
        lastAccuracyM = null,
        lastTickElapsedMs = elapsedNow,
      )
      stepsAtStartOfWalk = 0
      lastAcceptedLoc = null
    }
    markMoving(elapsedNow)
    pauseAnchorLatLng = null
    initialStepCounter = recoveredStepCounter
    lastStepCounter = recoveredStepCounter
    stepsWhileAutoPaused = 0
    saveMetaThrottled(meta!!, force = true)
    holdRecordingLock()

    val notification = buildNotification(meta!!)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }

    cancelInterrupted(this)

    configureLocationUpdates(desiredRecordingLocationMode())
    startStepSensor()
    scheduleTicker()
    emitDelta()
  }

  private fun notifyInterrupted(stored: ActiveWalkMeta) {
    val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      mgr.createNotificationChannel(
        NotificationChannel(STOPPED_CHANNEL_ID, "Walk stopped", NotificationManager.IMPORTANCE_HIGH).apply {
          description = "Says when the phone stopped a walk"
          setShowBadge(false)
        },
      )
    }
    val km = String.format(Locale.US, "%.2f km", stored.distanceM / 1000.0)
    mgr.notify(
      STOPPED_NOTIFICATION_ID,
      notificationBase(STOPPED_CHANNEL_ID, stored)
        .setContentTitle("Walk stopped recording")
        .setContentText("$km saved · Tap to continue")
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .setAutoCancel(true)
        .build(),
    )
  }

  private fun setPaused(manual: Boolean, idleDeductionMs: Long = 0L) {
    val current = meta ?: return
    if (current.status == "paused" && manual) return
    val elapsedNow = SystemClock.elapsedRealtime()
    val now =
      if (walkStartElapsedMs > 0L) walkStartWallMs + (elapsedNow - walkStartElapsedMs).coerceAtLeast(0L)
      else System.currentTimeMillis()
    val nextStatus = if (manual) "paused" else "auto_paused"
    val adjustedMovingMs = (current.movingMs - idleDeductionMs).coerceAtLeast(0L)
    lastTickElapsedMs = elapsedNow
    tickDueElapsedMs = 0L
    closedAt = null
    meta = current.copy(
      status = nextStatus,
      movingMs = adjustedMovingMs,
      lastTickMs = now,
      lastTickElapsedMs = elapsedNow,
      stepCounter = if (manual) null else current.stepCounter,
    )
    stepsWhileAutoPaused = 0
    pauseAnchorLatLng = motionFilter.smoothedPosition() ?: lastAcceptedLoc?.let { it.latitude to it.longitude }
    if (manual) {
      releaseStepFetchLock()
      releaseRecordingLock()
      stopLocationUpdates()
      stopStepSensor()
      initialStepCounter = null
      lastStepCounter = null
      motionFilter.reset()
    } else {
      configureLocationUpdates(LocationMode.AUTO_PAUSED)
    }
    // Mark a pause by hand in the persisted point log so distance never bridges it.
    if (manual) lastAcceptedLoc?.let { loc ->
      if (points.lastOrNull()?.paused != true) {
        val pausePt = RawPoint(
          lat = loc.latitude,
          lng = loc.longitude,
          timeMs = now,
          altitudeM = if (loc.hasAltitude()) loc.altitude else null,
          accuracyM = if (loc.hasAccuracy()) loc.accuracy else null,
          speedMps = 0f,
          paused = true,
        )
        points.add(pausePt)
        pendingDiskPoints.add(pausePt)
        trackFixes.add(
          TrackFix(
            lat = pausePt.lat,
            lng = pausePt.lng,
            timeMs = pausePt.timeMs,
            altitudeM = pausePt.altitudeM,
            accuracyM = pausePt.accuracyM?.toDouble(),
            speedMps = 0.0,
            paused = true,
          ),
        )
      }
    }
    flushPendingPoints(force = true)
    saveMetaThrottled(meta!!, force = true)
    updateNotification(force = true)
    scheduleTicker()
    emitDelta()
  }

  /** `at` is where the person was seen moving again after an auto-pause. */
  private fun setResumed(extraSteps: Int = 0, at: Location? = null) {
    val current = meta ?: return
    if (!hasLocationPermission(this)) {
      stopLocationUpdates()
      meta = current.copy(status = "permission_lost")
      flushPendingPoints(force = true)
      saveMetaThrottled(meta!!, force = true)
      updateNotification(force = true)
      scheduleTicker()
      emitDelta()
      return
    }
    val elapsedNow = SystemClock.elapsedRealtime()
    val now =
      if (walkStartElapsedMs > 0L) walkStartWallMs + (elapsedNow - walkStartElapsedMs).coerceAtLeast(0L)
      else System.currentTimeMillis()
    lastTickElapsedMs = elapsedNow
    // Who got further during an auto-pause was moving for a part of it.
    val anchor = pauseAnchorLatLng
    val movedMs = if (current.status == "auto_paused" && at != null && anchor != null) {
      WalkTrackMath.movingMsFor(
        WalkTrackMath.haversineM(anchor.first, anchor.second, at.latitude, at.longitude),
        elapsedNow - lastMovingElapsedMs,
      )
    } else {
      0L
    }
    meta = current.copy(
      status = "recording",
      steps = current.steps + extraSteps.coerceAtLeast(0),
      movingMs = current.movingMs + movedMs,
      lastTickMs = now,
      lastTickElapsedMs = elapsedNow,
      stepCounter = lastStepCounter,
    )
    holdRecordingLock()
    markMoving(elapsedNow)
    pauseAnchorLatLng = null
    stepsWhileAutoPaused = 0
    saveMetaThrottled(meta!!, force = true)
    configureLocationUpdates(desiredRecordingLocationMode())
    if (stepSensor == null) {
      startStepSensor()
    }
    updateNotification(force = true)
    scheduleTicker()
    emitDelta()
  }

  private fun stopWalk(clearPersisted: Boolean) {
    handler.removeCallbacks(ticker)
    tickDueElapsedMs = 0L
    releaseStepFetchLock()
    releaseRecordingLock()
    stopLocationUpdates()
    stopStepSensor()
    val current = meta
    if (current != null) {
      if (clearPersisted) {
        pendingDiskPoints.clear()
        WalkStorage.clearActive(this, current.accountId)
      } else {
        flushPendingPoints(force = true)
        WalkStorage.saveMeta(this, current)
      }
    }
    meta = null
    points.clear()
    pendingDiskPoints.clear()
    trackFixes.clear()
    liveSmoother.reset()
    motionFilter.reset()
    pauseAnchorLatLng = null
    lastEmittedPointCount = 0
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  /** False when it must run again shortly, once waiting steps have arrived. */
  private fun onTick(): Boolean {
    releaseStepFetchLock()
    val current = meta ?: return true
    val elapsedNow = SystemClock.elapsedRealtime()
    val now = System.currentTimeMillis()

    if (!hasLocationPermission(this)) {
      if (current.status != "permission_lost") {
        stopLocationUpdates()
        lastTickElapsedMs = elapsedNow
        meta = current.copy(status = "permission_lost", lastTickMs = now, lastTickElapsedMs = elapsedNow)
        flushPendingPoints(force = true)
        saveMetaThrottled(meta!!, force = true)
        updateNotification(force = true)
        emitDelta()
      }
      return true
    }

    if (current.status == "recording") {
      holdRecordingLock()
      val next = advanceMovingClock(elapsedNow, now) ?: return true

      // Auto-pause if standing still for >= 20 seconds after walk has started moving.
      // Subtract the idle period so standing still does not remain in moving time.
      val idleMs = (elapsedNow - lastMovingElapsedMs).coerceAtLeast(0L)
      if (next.autoPauseEnabled && points.size >= 2 && idleMs >= AUTO_PAUSE_IDLE_MS) {
        if (fetchStepsAfterSleep()) return false
        setPaused(manual = false, idleDeductionMs = next.movingMs - movingMsAtLastMove)
        return true
      }
      flushPendingPoints(force = false)
      saveMetaThrottled(next, force = false)
    } else {
      lastTickElapsedMs = elapsedNow
      val monotonicWallMs =
        if (walkStartElapsedMs > 0L) walkStartWallMs + (elapsedNow - walkStartElapsedMs).coerceAtLeast(0L)
        else now
      meta = current.copy(lastTickMs = monotonicWallMs, lastTickElapsedMs = elapsedNow)
    }

    updateNotification()
    emitDelta()
    return true
  }

  @SuppressLint("MissingPermission")
  private fun configureLocationUpdates(mode: LocationMode) {
    if (mode == LocationMode.STOPPED) {
      stopLocationUpdates()
      return
    }
    if (!hasLocationPermission(this)) {
      stopLocationUpdates()
      meta = meta?.copy(status = "permission_lost")
      emitDelta()
      return
    }
    if (currentLocationMode == mode && (fusedCallback != null || legacyListener != null)) {
      return
    }
    stopLocationUpdates()

    val intervalMs: Long
    val minUpdateIntervalMs: Long
    val minDistanceM: Float
    val maxUpdateDelayMs: Long
    when (mode) {
      LocationMode.LIVE -> {
        intervalMs = 1500L
        minUpdateIntervalMs = 1000L
        minDistanceM = 1f
        maxUpdateDelayMs = 0L
      }
      LocationMode.SCREEN_OFF -> {
        intervalMs = 1500L
        minUpdateIntervalMs = 1000L
        minDistanceM = 2f
        maxUpdateDelayMs = 5000L
      }
      LocationMode.AUTO_PAUSED -> {
        intervalMs = 3000L
        minUpdateIntervalMs = 1500L
        minDistanceM = 3f
        maxUpdateDelayMs = 0L
      }
      LocationMode.STOPPED -> return
    }

    val playServicesOk =
      GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(this) == ConnectionResult.SUCCESS

    if (playServicesOk) {
      try {
        val client = LocationServices.getFusedLocationProviderClient(this)
        val builder = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, intervalMs)
          .setMinUpdateIntervalMillis(minUpdateIntervalMs)
          .setMinUpdateDistanceMeters(minDistanceM)
        if (maxUpdateDelayMs > 0L) {
          builder.setMaxUpdateDelayMillis(maxUpdateDelayMs)
        }
        val request = builder.build()
        val cb = object : LocationCallback() {
          override fun onLocationResult(result: LocationResult) {
            // Process batched fixes strictly in chronological order using elapsedRealtimeNanos.
            val ordered = result.locations.sortedBy {
              if (it.elapsedRealtimeNanos > 0L) it.elapsedRealtimeNanos else it.time * 1_000_000L
            }
            for (loc in ordered) onLocation(loc)
            if (ordered.size > 1) flushPendingPoints(force = true)
          }
        }
        client.requestLocationUpdates(request, cb, Looper.getMainLooper())
        if (points.isEmpty()) {
          client.lastLocation.addOnSuccessListener { loc ->
            if (loc != null && points.isEmpty() && isFreshLastLocation(loc)) {
              onLocation(loc)
            }
          }
        }
        fusedClient = client
        fusedCallback = cb
        usingGpsFallback = false
        currentLocationMode = mode
        return
      } catch (_: Exception) {
        // Fall through to LocationManager.
      }
    }

    usingGpsFallback = true
    try {
      val mgr = getSystemService(Context.LOCATION_SERVICE) as LocationManager
      val listener = object : LocationListener {
        override fun onLocationChanged(location: Location) = onLocation(location)
        @Deprecated("Deprecated in API 29")
        override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
        override fun onProviderEnabled(provider: String) {
          val activeMode = currentLocationMode
          currentLocationMode = LocationMode.STOPPED
          if (activeMode != LocationMode.STOPPED) {
            configureLocationUpdates(activeMode)
          }
          emitDelta()
        }
        override fun onProviderDisabled(provider: String) = emitDelta()
      }
      val gpsEnabled = mgr.isProviderEnabled(LocationManager.GPS_PROVIDER)
      if (gpsEnabled) {
        mgr.requestLocationUpdates(LocationManager.GPS_PROVIDER, intervalMs, minDistanceM, listener, Looper.getMainLooper())
      } else if (mgr.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
        mgr.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, intervalMs.coerceAtLeast(3000L), minDistanceM.coerceAtLeast(2f), listener, Looper.getMainLooper())
      }
      locationManager = mgr
      legacyListener = listener
      currentLocationMode = mode
    } catch (_: SecurityException) {
      stopLocationUpdates()
      meta = meta?.copy(status = "permission_lost")
      emitDelta()
    }
  }

  private fun stopLocationUpdates() {
    fusedCallback?.let { cb -> fusedClient?.removeLocationUpdates(cb) }
    fusedCallback = null
    fusedClient = null
    legacyListener?.let { l ->
      try { locationManager?.removeUpdates(l) } catch (_: Exception) {}
    }
    legacyListener = null
    locationManager = null
    currentLocationMode = LocationMode.STOPPED
  }

  private fun onLocation(loc: Location) {
    val current0 = meta ?: return
    val elapsedNow = SystemClock.elapsedRealtime()
    val nowWall = System.currentTimeMillis()
    val locTimeMs = locationTimeMs(loc)
    val acc = if (loc.hasAccuracy()) loc.accuracy else null
    val speed = if (loc.hasSpeed()) loc.speed else null

    // Advance the moving clock when a location arrives (keeps movingMs accurate even if ticker slept).
    val current = (if (current0.status == "recording") advanceMovingClock(elapsedNow, nowWall) else current0) ?: return
    // Always surface latest accuracy for GPS quality indicator.
    meta = current.copy(lastAccuracyM = acc)

    if (current.status == "paused" || current.status == "permission_lost") {
      emitDelta()
      return
    }

    holdRecordingLock()

    // A poor position is dropped, but its speed still says that someone moves, so nobody gets paused.
    if (acc != null && acc > WalkTrackMath.MAX_ACCURACY_M) {
      if (speed != null && speed >= SURELY_MOVING_MPS) {
        if (current.status == "auto_paused") setResumed(extraSteps = stepsWhileAutoPaused) else markMoving(elapsedNow)
      }
      emitDelta()
      return
    }

    val fix = TrackFix(
      lat = loc.latitude,
      lng = loc.longitude,
      timeMs = locTimeMs,
      altitudeM = if (loc.hasAltitude()) loc.altitude else null,
      accuracyM = acc?.toDouble(),
      speedMps = speed?.toDouble(),
      paused = false,
    )
    // Keep the forward filter running on every valid fix, including while auto-paused.
    val step = motionFilter.step(fix)
    // Kept while recording, also when it looks like a spike: the fixes after it may show that it was a ride.
    if (!step.accepted && current.status == "auto_paused") {
      emitDelta()
      return
    }

    if (current.status == "auto_paused") {
      val anchor = pauseAnchorLatLng ?: lastAcceptedLoc?.let { it.latitude to it.longitude }
      val shouldResume = if (anchor != null) {
        motionFilter.shouldResumeFromAutoPause(step, speed?.toDouble(), acc?.toDouble(), anchor.first, anchor.second)
      } else {
        step.moving
      }
      if (shouldResume) {
        setResumed(extraSteps = stepsWhileAutoPaused, at = loc)
      } else {
        emitDelta()
        return
      }
    }

    val pt = RawPoint(
      lat = loc.latitude,
      lng = loc.longitude,
      timeMs = locTimeMs,
      altitudeM = if (loc.hasAltitude()) loc.altitude else null,
      accuracyM = acc,
      speedMps = speed,
      paused = false,
    )
    points.add(pt)
    pendingDiskPoints.add(pt)
    trackFixes.add(fix)
    flushPendingPoints(force = false)
    if (step.accepted) {
      lastAcceptedLoc = Location(loc).apply { time = locTimeMs }
      closedAt?.let { (lat, lng) ->
        val movedMs = WalkTrackMath.movingMsFor(WalkTrackMath.haversineM(lat, lng, loc.latitude, loc.longitude), closedForMs)
        meta = meta?.let { it.copy(movingMs = it.movingMs + movedMs) }
        closedAt = null
      }
    }
    if (step.moving) {
      markMoving(elapsedNow)
    }

    val smoothedDistM = liveSmoother.distanceM(trackFixes)
    val latest = meta ?: current
    val updated = latest.copy(
      distanceM = smoothedDistM,
      lastAccuracyM = acc,
    )
    meta = updated
    saveMetaThrottled(updated, force = false)
    updateNotification()
    emitDelta()
  }

  private fun startStepSensor() {
    if (!hasActivityRecognitionPermission(this)) return
    val mgr = getSystemService(Context.SENSOR_SERVICE) as SensorManager
    val sensor = mgr.getDefaultSensor(Sensor.TYPE_STEP_COUNTER) ?: return
    // Batch hardware step counter events up to 5 s so the sensor hub can sleep the AP without losing steps.
    mgr.registerListener(this, sensor, SensorManager.SENSOR_DELAY_NORMAL, STEP_BATCH_LATENCY_US)
    sensorManager = mgr
    stepSensor = sensor
  }

  private fun stopStepSensor() {
    sensorManager?.unregisterListener(this)
    sensorManager = null
    stepSensor = null
  }

  override fun onSensorChanged(event: SensorEvent?) {
    if (event?.sensor?.type != Sensor.TYPE_STEP_COUNTER) return
    val value = event.values.firstOrNull() ?: return
    val current = meta ?: return
    // Also update all-day sensor step count.
    WalkStorage.recordHardwareStepTotal(this, current.accountId, value)

    if (initialStepCounter == null) {
      initialStepCounter = value
      lastStepCounter = value
      meta = current.copy(stepCounter = value)
      return
    }
    val prev = lastStepCounter ?: value
    // Lower means late: this service does not outlive a restart of the phone, where the counter begins again.
    val delta = (value - prev).toInt()
    if (delta <= 0) return
    lastStepCounter = value

    if (current.status == "recording") {
      // Steps count as moving so weak GPS does not auto-pause someone who is walking.
      markMoving(SystemClock.elapsedRealtime())
      val updated = current.copy(steps = current.steps + delta, stepCounter = value)
      meta = updated
      saveMetaThrottled(updated, force = false)
    } else if (current.status == "auto_paused") {
      stepsWhileAutoPaused += delta
      if (stepsWhileAutoPaused >= AUTO_RESUME_STEPS) {
        setResumed(extraSteps = stepsWhileAutoPaused)
      }
    }
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}

  private fun ensureChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    val channel = NotificationChannel(CHANNEL_ID, "Walk recording", NotificationManager.IMPORTANCE_LOW).apply {
      description = "Shows distance and time while recording a walk"
      setShowBadge(false)
    }
    mgr.createNotificationChannel(channel)
  }

  private fun openIntent(walk: ActiveWalkMeta): Intent =
    if (walk.notificationUrl.isNotBlank()) {
      Intent(Intent.ACTION_VIEW, Uri.parse(walk.notificationUrl)).apply {
        setPackage(packageName)
        flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
      }
    } else {
      packageManager.getLaunchIntentForPackage(packageName) ?: Intent()
    }

  /** The app's icon and color, and a tap that opens the walk. */
  private fun notificationBase(channelId: String, walk: ActiveWalkMeta): NotificationCompat.Builder {
    // expo-notifications' config plugin writes these from the app config's icon and color.
    val icon = resources.getIdentifier("notification_icon", "drawable", packageName)
    val color = resources.getIdentifier("notification_icon_color", "color", packageName)
    return NotificationCompat.Builder(this, channelId)
      .setSmallIcon(if (icon != 0) icon else applicationInfo.icon)
      .setColor(if (color != 0) getColor(color) else NotificationCompat.COLOR_DEFAULT)
      .setContentIntent(
        PendingIntent.getActivity(
          this, 100, openIntent(walk), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        ),
      )
  }

  private fun buildNotification(current: ActiveWalkMeta): Notification {
    val km = String.format(Locale.US, "%.2f km", current.distanceM / 1000.0)
    val totalSec = (current.movingMs / 1000L).coerceAtLeast(0L)
    val h = totalSec / 3600
    val m = (totalSec % 3600) / 60
    val s = totalSec % 60
    val clock = if (h > 0) String.format(Locale.US, "%d:%02d:%02d", h, m, s) else String.format(Locale.US, "%02d:%02d", m, s)
    val statusLabel = when {
      storageFull -> "Storage full"
      current.status == "paused" -> "Paused"
      current.status == "auto_paused" -> "Auto-paused"
      current.status == "permission_lost" -> "Location permission needed"
      else -> "Walking"
    }

    val isPaused = current.status == "paused" || current.status == "auto_paused"
    val toggleAction = if (isPaused) WalkActionReceiver.ACTION_RESUME else WalkActionReceiver.ACTION_PAUSE
    val toggleLabel = if (isPaused) "Resume" else "Pause"
    val togglePi = PendingIntent.getBroadcast(
      this, 101, Intent(this, WalkActionReceiver::class.java).setAction(toggleAction),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    // Finish opens walk/record directly with a one-time finish token (works even when JS was closed).
    val finishIntent = if (current.notificationUrl.isNotBlank()) {
      val finishUri = Uri.parse(current.notificationUrl)
        .buildUpon()
        .appendQueryParameter("finish", current.id)
        .build()
      Intent(Intent.ACTION_VIEW, finishUri).apply {
        setPackage(packageName)
        flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
      }
    } else {
      openIntent(current)
    }
    val finishPi = PendingIntent.getActivity(
      this, 102, finishIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    return notificationBase(CHANNEL_ID, current)
      .setContentTitle("$statusLabel · $km")
      .setContentText("$clock · ${current.steps} steps")
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setSilent(true)
      .setCategory(NotificationCompat.CATEGORY_WORKOUT)
      .addAction(0, toggleLabel, togglePi)
      .addAction(0, "Finish", finishPi)
      .build()
  }

  private fun updateNotification(force: Boolean = false) {
    val current = meta ?: return
    val elapsedNow = SystemClock.elapsedRealtime()
    if (!force && !isScreenInteractive) return
    if (!force && lastNotifyElapsedMs > 0L && elapsedNow - lastNotifyElapsedMs < NOTIFY_INTERVAL_MS) return
    lastNotifyElapsedMs = elapsedNow
    val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    mgr.notify(NOTIFICATION_ID, buildNotification(current))
  }

  fun currentSnapshot(): Map<String, Any?>? {
    if (stopping) return null
    val current = meta ?: return null
    flushPendingPoints(force = true)
    val copy = points.toList()
    lastEmittedPointCount = copy.size
    return buildSnapshotMap(this, current, copy, isLiveService = true)
  }

  /**
   * Returns only points from `fromIndex` onwards so foreground return on multi-hour
   * walks avoids re-serializing thousands of points already held by JS.
   */
  fun currentDelta(fromIndex: Int): Map<String, Any?>? {
    if (stopping) return null
    val current = meta ?: return null
    val total = points.size
    val safeFrom = fromIndex.coerceIn(0, total)
    val newPts = if (safeFrom < total) points.subList(safeFrom, total).map { it.toMap() } else emptyList()
    lastEmittedPointCount = total
    return buildDeltaMap(this, current, safeFrom, newPts, total)
  }

  private fun markStopping() {
    stopping = true
  }

  private fun emitDelta() {
    // Send nothing to JavaScript while the app is in the background or screen is off.
    if (!WalkTrackerModule.isForeground) return
    val current = meta ?: return
    val total = points.size
    val fromIndex = lastEmittedPointCount.coerceIn(0, total)
    val newPts = if (fromIndex < total) points.subList(fromIndex, total).map { it.toMap() } else emptyList()
    lastEmittedPointCount = total
    WalkTrackerModule.emitUpdate(buildDeltaMap(this, current, fromIndex, newPts, total))
  }

  companion object {
    private const val CHANNEL_ID = "walk_recording"
    private const val NOTIFICATION_ID = 4201
    private const val STOPPED_CHANNEL_ID = "walk_stopped"
    private const val STOPPED_NOTIFICATION_ID = 4202
    private const val AUTO_PAUSE_IDLE_MS = 20_000L
    private const val AUTO_RESUME_STEPS = 6
    private const val GAP_BREAK_MS = 120_000L
    /** A walk that Android closed for less than this goes on in a straight line. */
    private const val CLOSED_BREAK_MS = 30 * 60_000L
    private const val SURELY_MOVING_MPS = 1.5f
    private const val RECORDING_LOCK_MS = 10 * 60_000L
    private const val META_SAVE_INTERVAL_MS = 15_000L
    private const val POINT_FLUSH_INTERVAL_MS = 5_000L
    private const val POINT_FLUSH_BATCH_SIZE = 5
    private const val NOTIFY_INTERVAL_MS = 5_000L
    private const val SCREEN_ON_TICK_MS = 1_000L
    private const val SCREEN_OFF_TICK_MS = 10_000L
    private const val STEP_BATCH_LATENCY_US = 5_000_000
    private const val LATE_TICK_MS = 5_000L
    private const val STEP_FETCH_MS = 1_000L
    private const val MAX_LAST_LOCATION_AGE_NANOS = 10_000_000_000L

    private const val ACTION_START = "expo.modules.walktracker.START"
    private const val ACTION_PAUSE = "expo.modules.walktracker.PAUSE"
    private const val ACTION_RESUME = "expo.modules.walktracker.RESUME"
    private const val ACTION_AUTO_PAUSE = "expo.modules.walktracker.AUTO_PAUSE"
    private const val ACTION_STOP = "expo.modules.walktracker.STOP"

    private const val EXTRA_ID = "id"
    private const val EXTRA_ACCOUNT_ID = "accountId"
    private const val EXTRA_AUTO_PAUSE = "autoPause"
    private const val EXTRA_URL = "url"
    private const val EXTRA_CLEAR = "clear"

    /** `ApplicationExitInfo.REASON_PACKAGE_UPDATED`, which needs Android 14. */
    private const val REASON_PACKAGE_UPDATED = 16

    @Volatile
    var instance: WalkRecordingService? = null
      private set

    fun start(context: Context, id: String, accountId: String, autoPause: Boolean, url: String) {
      val intent = Intent(context, WalkRecordingService::class.java).apply {
        action = ACTION_START
        putExtra(EXTRA_ID, id)
        putExtra(EXTRA_ACCOUNT_ID, accountId)
        putExtra(EXTRA_AUTO_PAUSE, autoPause)
        putExtra(EXTRA_URL, url)
      }
      ContextCompat.startForegroundService(context, intent)
    }

    fun pause(context: Context) {
      if (instance == null) return
      context.startService(Intent(context, WalkRecordingService::class.java).setAction(ACTION_PAUSE))
    }

    fun resume(context: Context) {
      if (instance == null) return
      context.startService(Intent(context, WalkRecordingService::class.java).setAction(ACTION_RESUME))
    }

    fun setAutoPause(context: Context, enabled: Boolean) {
      if (instance == null) return
      val intent = Intent(context, WalkRecordingService::class.java).apply {
        action = ACTION_AUTO_PAUSE
        putExtra(EXTRA_AUTO_PAUSE, enabled)
      }
      context.startService(intent)
    }

    fun stop(context: Context, clearPersisted: Boolean): Map<String, Any?>? {
      val svc = instance
      val snapshot = svc?.currentSnapshot()
      if (svc != null) {
        svc.markStopping()
        val intent = Intent(context, WalkRecordingService::class.java).apply {
          action = ACTION_STOP
          putExtra(EXTRA_CLEAR, clearPersisted)
        }
        context.startService(intent)
      }
      return snapshot
    }

    fun cancelInterrupted(context: Context) {
      (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(STOPPED_NOTIFICATION_ID)
    }

    /** What closed the app after `sinceMs`: "phone", "person", "update" or "crash". Null when Android does not say. */
    private fun closedBy(context: Context, sinceMs: Long): String? {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return null
      val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
      val exits = try {
        am.getHistoricalProcessExitReasons(context.packageName, 0, 10)
      } catch (_: Exception) {
        return null
      }
      // The first end of the app's main process after the walk's last sign of life.
      val exit = exits
        .filter { it.processName == context.packageName && it.timestamp >= sinceMs }
        .minByOrNull { it.timestamp } ?: return null
      return when (exit.reason) {
        ApplicationExitInfo.REASON_CRASH, ApplicationExitInfo.REASON_CRASH_NATIVE, ApplicationExitInfo.REASON_ANR,
        ApplicationExitInfo.REASON_INITIALIZATION_FAILURE, ApplicationExitInfo.REASON_EXIT_SELF -> "crash"
        ApplicationExitInfo.REASON_USER_REQUESTED, ApplicationExitInfo.REASON_USER_STOPPED -> "person"
        REASON_PACKAGE_UPDATED -> "update"
        ApplicationExitInfo.REASON_PERMISSION_CHANGE -> null
        else -> "phone"
      }
    }

    fun hasFineLocation(context: Context): Boolean =
      ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED

    fun hasCoarseLocation(context: Context): Boolean =
      ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

    fun hasLocationPermission(context: Context): Boolean = hasFineLocation(context) || hasCoarseLocation(context)

    fun hasActivityRecognitionPermission(context: Context): Boolean =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED
      } else {
        true
      }

    fun isLocationEnabled(context: Context): Boolean {
      val mgr = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
      return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        mgr.isLocationEnabled
      } else {
        mgr.isProviderEnabled(LocationManager.GPS_PROVIDER) || mgr.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
      }
    }

    fun isBatterySaver(context: Context): Boolean {
      val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
      return pm.isPowerSaveMode
    }

    fun isBackgroundRestricted(context: Context): Boolean {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return false
      val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
      return am.isBackgroundRestricted
    }

    private fun baseMetaMap(context: Context, meta: ActiveWalkMeta, isLiveService: Boolean): MutableMap<String, Any?> {
      val now = System.currentTimeMillis()
      val elapsedNow = SystemClock.elapsedRealtime()
      val acc = meta.lastAccuracyM
      val gpsQuality = when {
        acc == null -> "none"
        acc <= 20f -> "good"
        else -> "weak"
      }
      val bootTimeMs = now - elapsedNow
      val interruptedByReboot =
        !isLiveService &&
          (bootTimeMs > meta.lastTickMs + 5_000L || (meta.lastTickElapsedMs != null && elapsedNow < meta.lastTickElapsedMs))
      val svc = instance
      val elapsedMs = if (isLiveService && svc != null && svc.walkStartElapsedMs > 0L) {
        (elapsedNow - svc.walkStartElapsedMs).coerceAtLeast(meta.movingMs)
      } else {
        (meta.lastTickMs - meta.startedAt).coerceAtLeast(meta.movingMs)
      }
      return mutableMapOf(
        "id" to meta.id,
        "accountId" to meta.accountId,
        "startedAt" to meta.startedAt.toDouble(),
        "status" to meta.status,
        "autoPauseEnabled" to meta.autoPauseEnabled,
        "steps" to meta.steps,
        "distanceM" to meta.distanceM,
        "movingMs" to meta.movingMs.toDouble(),
        "elapsedMs" to elapsedMs.toDouble(),
        "lastAccuracyM" to acc?.toDouble(),
        "gpsQuality" to gpsQuality,
        "locationEnabled" to isLocationEnabled(context),
        "batterySaver" to isBatterySaver(context),
        "backgroundRestricted" to isBackgroundRestricted(context),
        "usingGpsFallback" to (svc?.usingGpsFallback == true),
        "storageFull" to (svc?.storageFull == true),
        "interruptedByReboot" to interruptedByReboot,
        "approximateOnly" to (!hasFineLocation(context) && hasCoarseLocation(context)),
      )
    }

    fun buildSnapshotMap(
      context: Context,
      meta: ActiveWalkMeta,
      pts: List<RawPoint>,
      isLiveService: Boolean = false,
    ): Map<String, Any?> {
      val map = baseMetaMap(context, meta, isLiveService)
      map["points"] = pts.map { it.toMap() }
      if (!isLiveService) map["closedBy"] = closedBy(context, meta.lastTickMs)
      return map
    }

    fun buildDeltaMap(
      context: Context,
      meta: ActiveWalkMeta,
      fromIndex: Int,
      newPts: List<Map<String, Any?>>,
      totalPoints: Int,
    ): Map<String, Any?> {
      val map = baseMetaMap(context, meta, isLiveService = true)
      map["pointsFromIndex"] = fromIndex
      map["newPoints"] = newPts
      map["totalPoints"] = totalPoints
      return map
    }

    private fun haversineM(lat1: Double, lng1: Double, lat2: Double, lng2: Double): Double {
      val r = 6_371_000.0
      val dLat = Math.toRadians(lat2 - lat1)
      val dLng = Math.toRadians(lng2 - lng1)
      val a = sin(dLat / 2) * sin(dLat / 2) +
        cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) * sin(dLng / 2) * sin(dLng / 2)
      return 2 * r * atan2(sqrt(a), sqrt(1 - a))
    }
  }
}
