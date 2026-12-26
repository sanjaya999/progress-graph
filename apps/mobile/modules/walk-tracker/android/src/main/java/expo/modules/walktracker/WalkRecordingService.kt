package expo.modules.walktracker

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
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
 * - Appends every point to disk immediately via WalkStorage (`noBackupFilesDir`)
 *   and throttles metadata writes to at most every 5 seconds plus state changes.
 * - Holds a PARTIAL_WAKE_LOCK while recording (released on manual pause, stop,
 *   permission loss, and destroy) so long screen-off walks never stall.
 * - Uses each location's own `elapsedRealtimeNanos` timestamp in order.
 * - Splits segments on gaps over 2 minutes without bridging distance.
 * - Emits only incremental point deltas to JS, and emits nothing in the background.
 */
class WalkRecordingService : Service(), SensorEventListener {
  private val handler = Handler(Looper.getMainLooper())
  private var fusedClient: FusedLocationProviderClient? = null
  private var fusedCallback: LocationCallback? = null
  private var locationManager: LocationManager? = null
  private var legacyListener: LocationListener? = null
  private var sensorManager: SensorManager? = null
  private var stepSensor: Sensor? = null
  private var wakeLock: PowerManager.WakeLock? = null

  private var meta: ActiveWalkMeta? = null
  @Volatile private var stopping: Boolean = false
  private val points = ArrayList<RawPoint>()
  private val trackFixes = ArrayList<TrackFix>()
  private val liveSmoother = LiveTrackSmoother()
  private val motionFilter = ForwardMotionFilter()
  private var lastAcceptedLoc: Location? = null
  private var lastMovingAtMs: Long = 0L
  /** Moving time at `lastMovingAtMs`. What was counted since then goes when the walk auto-pauses. */
  private var movingMsAtLastMove: Long = 0L
  private var pauseAnchorLatLng: Pair<Double, Double>? = null
  private var initialStepCounter: Float? = null
  private var lastStepCounter: Float? = null
  private var stepsAtStartOfWalk: Int = 0
  private var stepsWhileAutoPaused: Int = 0
  private var lastNotifyMs: Long = 0L
  private var lastMetaSaveMs: Long = 0L
  private var lastEmittedPointCount: Int = 0

  private val ticker = object : Runnable {
    override fun run() {
      onTick()
      handler.postDelayed(this, 1000L)
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    ensureChannel()
    instance = this
  }

  override fun onDestroy() {
    handler.removeCallbacks(ticker)
    stopLocationUpdates()
    stopStepSensor()
    releaseWakeLock()
    if (instance === this) instance = null
    super.onDestroy()
  }

  private fun acquireWakeLock() {
    try {
      if (wakeLock == null) {
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ProgressGraph:WalkRecording").apply {
          setReferenceCounted(false)
        }
      }
      if (wakeLock?.isHeld != true) {
        wakeLock?.acquire(WAKE_LOCK_TIMEOUT_MS)
      }
    } catch (_: Exception) {
      // Best effort; recording still runs as a foreground service.
    }
  }

  private fun releaseWakeLock() {
    try {
      if (wakeLock?.isHeld == true) {
        wakeLock?.release()
      }
    } catch (_: Exception) {
      // Already released.
    }
  }

  private fun saveMetaThrottled(current: ActiveWalkMeta, force: Boolean = false) {
    val now = System.currentTimeMillis()
    if (!force && now - lastMetaSaveMs < META_SAVE_INTERVAL_MS) return
    lastMetaSaveMs = now
    WalkStorage.saveMeta(this, current)
  }

  /**
   * Advances `movingMs` while recording, both on timer ticks and on location
   * arrivals, with no artificial 5-second cap. Gaps over 2 minutes are not
   * counted as moving time.
   */
  private fun advanceMovingClock(now: Long): ActiveWalkMeta? {
    val current = meta ?: return null
    if (current.status != "recording") return current
    val dt = (now - current.lastTickMs).coerceAtLeast(0L)
    val addMs = if (dt <= GAP_BREAK_MS) dt else 0L
    val next = current.copy(movingMs = current.movingMs + addMs, lastTickMs = now)
    meta = next
    return next
  }

  private fun markMoving(now: Long) {
    lastMovingAtMs = now
    movingMsAtLastMove = meta?.movingMs ?: 0L
  }

  private fun locationTimeMs(loc: Location): Long {
    val nowWall = System.currentTimeMillis()
    val elapsedNanos = loc.elapsedRealtimeNanos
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
    return START_NOT_STICKY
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
    points.clear()
    trackFixes.clear()
    liveSmoother.reset()
    motionFilter.reset()
    lastEmittedPointCount = 0
    if (existing != null && existing.id == id) {
      // Resuming a recovered walk after process death.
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
      val gapMs = (now - existing.lastTickMs).coerceAtLeast(0L)
      val recoveredMovingMs =
        if (existing.status == "recording" && gapMs <= GAP_BREAK_MS) existing.movingMs + gapMs
        else existing.movingMs

      lastAcceptedLoc = points.lastOrNull { !it.paused }?.let { pt ->
        Location("recovered").apply {
          latitude = pt.lat
          longitude = pt.lng
          time = pt.timeMs
        }
      }
      // If the recovery gap exceeded 2 minutes, mark a segment break so no straight line is bridged.
      if (gapMs > GAP_BREAK_MS && points.isNotEmpty() && !points.last().paused) {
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

      meta = existing.copy(
        status = "recording",
        autoPauseEnabled = autoPause,
        notificationUrl = url.ifBlank { existing.notificationUrl },
        distanceM = recoveredDistanceM,
        movingMs = recoveredMovingMs,
        lastTickMs = now,
      )
      stepsAtStartOfWalk = existing.steps
    } else {
      WalkStorage.clearActive(this, accountId)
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
      )
      stepsAtStartOfWalk = 0
      lastAcceptedLoc = null
    }
    markMoving(now)
    pauseAnchorLatLng = null
    initialStepCounter = null
    stepsWhileAutoPaused = 0
    saveMetaThrottled(meta!!, force = true)
    acquireWakeLock()

    val notification = buildNotification(meta!!)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }

    startLocationUpdates()
    startStepSensor()
    handler.removeCallbacks(ticker)
    handler.postDelayed(ticker, 1000L)
    emitDelta()
  }

  private fun setPaused(manual: Boolean, idleDeductionMs: Long = 0L) {
    val current = meta ?: return
    if (current.status == "paused" && manual) return
    val now = System.currentTimeMillis()
    val nextStatus = if (manual) "paused" else "auto_paused"
    val adjustedMovingMs = (current.movingMs - idleDeductionMs).coerceAtLeast(0L)
    meta = current.copy(status = nextStatus, movingMs = adjustedMovingMs, lastTickMs = now)
    stepsWhileAutoPaused = 0
    pauseAnchorLatLng = motionFilter.smoothedPosition() ?: lastAcceptedLoc?.let { it.latitude to it.longitude }
    if (manual) {
      releaseWakeLock()
      motionFilter.reset()
    }
    // Mark pause break in the persisted point log so distance never bridges it.
    lastAcceptedLoc?.let { loc ->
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
        WalkStorage.appendPoint(this, current.accountId, pausePt)
      }
    }
    saveMetaThrottled(meta!!, force = true)
    updateNotification(force = true)
    emitDelta()
  }

  private fun setResumed(extraSteps: Int = 0) {
    val current = meta ?: return
    if (!hasLocationPermission(this)) {
      releaseWakeLock()
      meta = current.copy(status = "permission_lost")
      saveMetaThrottled(meta!!, force = true)
      updateNotification(force = true)
      emitDelta()
      return
    }
    val now = System.currentTimeMillis()
    meta = current.copy(
      status = "recording",
      steps = current.steps + extraSteps.coerceAtLeast(0),
      lastTickMs = now,
    )
    markMoving(now)
    pauseAnchorLatLng = null
    stepsWhileAutoPaused = 0
    acquireWakeLock()
    saveMetaThrottled(meta!!, force = true)
    if (fusedCallback == null && legacyListener == null) {
      startLocationUpdates()
    }
    updateNotification(force = true)
    emitDelta()
  }

  private fun stopWalk(clearPersisted: Boolean) {
    handler.removeCallbacks(ticker)
    stopLocationUpdates()
    stopStepSensor()
    releaseWakeLock()
    val current = meta
    if (current != null) {
      if (clearPersisted) {
        WalkStorage.clearActive(this, current.accountId)
      } else {
        WalkStorage.saveMeta(this, current)
      }
    }
    meta = null
    points.clear()
    trackFixes.clear()
    liveSmoother.reset()
    motionFilter.reset()
    pauseAnchorLatLng = null
    lastEmittedPointCount = 0
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  private fun onTick() {
    val current = meta ?: return
    val now = System.currentTimeMillis()

    if (!hasLocationPermission(this)) {
      if (current.status != "permission_lost") {
        stopLocationUpdates()
        releaseWakeLock()
        meta = current.copy(status = "permission_lost", lastTickMs = now)
        saveMetaThrottled(meta!!, force = true)
        updateNotification(force = true)
        emitDelta()
      }
      return
    }

    if (current.status == "recording") {
      val next = advanceMovingClock(now) ?: return

      // Auto-pause if standing still for >= 20 seconds after walk has started moving.
      // Subtract the idle period so standing still does not remain in moving time.
      val idleMs = now - lastMovingAtMs
      if (next.autoPauseEnabled && points.size >= 2 && idleMs >= AUTO_PAUSE_IDLE_MS) {
        setPaused(manual = false, idleDeductionMs = next.movingMs - movingMsAtLastMove)
        return
      }
      saveMetaThrottled(next, force = false)
    } else {
      meta = current.copy(lastTickMs = now)
    }

    updateNotification()
    emitDelta()
  }

  @SuppressLint("MissingPermission")
  private fun startLocationUpdates() {
    if (!hasLocationPermission(this)) {
      releaseWakeLock()
      meta = meta?.copy(status = "permission_lost")
      emitDelta()
      return
    }
    stopLocationUpdates()

    val playServicesOk =
      GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(this) == ConnectionResult.SUCCESS

    if (playServicesOk) {
      try {
        val client = LocationServices.getFusedLocationProviderClient(this)
        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1500L)
          .setMinUpdateIntervalMillis(1000L)
          .setMinUpdateDistanceMeters(1f)
          .build()
        val cb = object : LocationCallback() {
          override fun onLocationResult(result: LocationResult) {
            // Process batched fixes strictly in chronological order using elapsedRealtimeNanos.
            val ordered = result.locations.sortedBy {
              if (it.elapsedRealtimeNanos > 0L) it.elapsedRealtimeNanos else it.time * 1_000_000L
            }
            for (loc in ordered) onLocation(loc)
          }
        }
        client.requestLocationUpdates(request, cb, Looper.getMainLooper())
        client.lastLocation.addOnSuccessListener { loc ->
          if (loc != null && points.isEmpty() && isFreshLastLocation(loc)) {
            onLocation(loc)
          }
        }
        fusedClient = client
        fusedCallback = cb
        return
      } catch (_: Exception) {
        // Fall through to LocationManager.
      }
    }

    try {
      val mgr = getSystemService(Context.LOCATION_SERVICE) as LocationManager
      val listener = object : LocationListener {
        override fun onLocationChanged(location: Location) = onLocation(location)
        @Deprecated("Deprecated in API 29")
        override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
        override fun onProviderEnabled(provider: String) {
          startLocationUpdates()
          emitDelta()
        }
        override fun onProviderDisabled(provider: String) = emitDelta()
      }
      if (mgr.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
        mgr.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1500L, 1f, listener, Looper.getMainLooper())
      }
      if (mgr.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
        mgr.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 3000L, 2f, listener, Looper.getMainLooper())
      }
      locationManager = mgr
      legacyListener = listener
    } catch (_: SecurityException) {
      releaseWakeLock()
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
  }

  private fun onLocation(loc: Location) {
    val current0 = meta ?: return
    val nowWall = System.currentTimeMillis()
    val locTimeMs = locationTimeMs(loc)
    val acc = if (loc.hasAccuracy()) loc.accuracy else null
    val speed = if (loc.hasSpeed()) loc.speed else null

    // Advance the moving clock when a location arrives (keeps movingMs accurate even if ticker slept).
    val current = (if (current0.status == "recording") advanceMovingClock(nowWall) else current0) ?: return
    // Always surface latest accuracy for GPS quality indicator.
    meta = current.copy(lastAccuracyM = acc)

    if (current.status == "paused" || current.status == "permission_lost") {
      emitDelta()
      return
    }

    // Drop poor accuracy samples (> 35 m).
    if (acc != null && acc > 35f) {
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
    if (!step.accepted) {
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
        setResumed(extraSteps = stepsWhileAutoPaused)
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
    trackFixes.add(fix)
    WalkStorage.appendPoint(this, current.accountId, pt)
    lastAcceptedLoc = Location(loc).apply { time = locTimeMs }
    if (step.moving) {
      markMoving(nowWall)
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
    mgr.registerListener(this, sensor, SensorManager.SENSOR_DELAY_UI)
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
      return
    }
    val prev = lastStepCounter ?: value
    val delta = if (value >= prev) (value - prev).toInt() else value.toInt()
    lastStepCounter = value
    if (delta <= 0) return

    if (current.status == "recording") {
      // Steps count as moving so weak GPS does not auto-pause someone who is walking.
      markMoving(System.currentTimeMillis())
      val updated = current.copy(steps = current.steps + delta)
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

  private fun buildNotification(current: ActiveWalkMeta): Notification {
    val km = String.format(Locale.US, "%.2f km", current.distanceM / 1000.0)
    val totalSec = (current.movingMs / 1000L).coerceAtLeast(0L)
    val h = totalSec / 3600
    val m = (totalSec % 3600) / 60
    val s = totalSec % 60
    val clock = if (h > 0) String.format(Locale.US, "%d:%02d:%02d", h, m, s) else String.format(Locale.US, "%02d:%02d", m, s)
    val statusLabel = when (current.status) {
      "paused" -> "Paused"
      "auto_paused" -> "Auto-paused"
      "permission_lost" -> "Location permission needed"
      else -> "Walking"
    }

    val openIntent = if (current.notificationUrl.isNotBlank()) {
      Intent(Intent.ACTION_VIEW, Uri.parse(current.notificationUrl)).apply {
        setPackage(packageName)
        flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
      }
    } else {
      packageManager.getLaunchIntentForPackage(packageName) ?: Intent()
    }
    val openPi = PendingIntent.getActivity(
      this, 100, openIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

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
      openIntent
    }
    val finishPi = PendingIntent.getActivity(
      this, 102, finishIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    // expo-notifications' config plugin writes these from the app config's icon and color.
    val icon = resources.getIdentifier("notification_icon", "drawable", packageName)
    val color = resources.getIdentifier("notification_icon_color", "color", packageName)

    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(if (icon != 0) icon else applicationInfo.icon)
      .setColor(if (color != 0) getColor(color) else NotificationCompat.COLOR_DEFAULT)
      .setContentTitle("$statusLabel · $km")
      .setContentText("$clock · ${current.steps} steps")
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setSilent(true)
      .setCategory(NotificationCompat.CATEGORY_WORKOUT)
      .setContentIntent(openPi)
      .addAction(0, toggleLabel, togglePi)
      .addAction(0, "Finish", finishPi)
      .build()
  }

  private fun updateNotification(force: Boolean = false) {
    val current = meta ?: return
    val now = System.currentTimeMillis()
    if (!force && now - lastNotifyMs < 2000L) return
    lastNotifyMs = now
    val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    mgr.notify(NOTIFICATION_ID, buildNotification(current))
  }

  fun currentSnapshot(): Map<String, Any?>? {
    if (stopping) return null
    val current = meta ?: return null
    val copy = points.toList()
    lastEmittedPointCount = copy.size
    return buildSnapshotMap(this, current, copy)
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
    private const val AUTO_PAUSE_IDLE_MS = 20_000L
    private const val AUTO_RESUME_STEPS = 6
    private const val GAP_BREAK_MS = 120_000L
    private const val META_SAVE_INTERVAL_MS = 5_000L
    private const val MAX_LAST_LOCATION_AGE_NANOS = 10_000_000_000L
    private const val WAKE_LOCK_TIMEOUT_MS = 6 * 60 * 60 * 1000L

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

    private fun baseMetaMap(context: Context, meta: ActiveWalkMeta): MutableMap<String, Any?> {
      val now = System.currentTimeMillis()
      val acc = meta.lastAccuracyM
      val gpsQuality = when {
        acc == null -> "none"
        acc <= 20f -> "good"
        else -> "weak"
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
        "elapsedMs" to (now - meta.startedAt).coerceAtLeast(meta.movingMs).toDouble(),
        "lastAccuracyM" to acc?.toDouble(),
        "gpsQuality" to gpsQuality,
        "locationEnabled" to isLocationEnabled(context),
        "batterySaver" to isBatterySaver(context),
        "approximateOnly" to (!hasFineLocation(context) && hasCoarseLocation(context)),
      )
    }

    fun buildSnapshotMap(context: Context, meta: ActiveWalkMeta, pts: List<RawPoint>): Map<String, Any?> {
      val map = baseMetaMap(context, meta)
      map["points"] = pts.map { it.toMap() }
      return map
    }

    fun buildDeltaMap(
      context: Context,
      meta: ActiveWalkMeta,
      fromIndex: Int,
      newPts: List<Map<String, Any?>>,
      totalPoints: Int,
    ): Map<String, Any?> {
      val map = baseMetaMap(context, meta)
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
