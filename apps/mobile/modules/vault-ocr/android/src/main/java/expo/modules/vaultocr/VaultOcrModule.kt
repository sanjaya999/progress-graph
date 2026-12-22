package expo.modules.vaultocr

import android.content.Context
import android.graphics.BitmapFactory
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Base64
import android.app.ActivityManager
import android.os.Process
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.devanagari.DevanagariTextRecognizerOptions
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.Promise
import java.util.concurrent.atomic.AtomicBoolean
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition


class VaultOcrModule : Module() {
  private val handler = Handler(Looper.getMainLooper())
  private val guard = Any()
  private var active: Runnable? = null
  private var engine: Gemma? = null
  private val busy = AtomicBoolean(false)
  private val context: Context get() = requireNotNull(appContext.reactContext).applicationContext
  private val files by lazy { ModelFiles(context) }
  private val prefs by lazy { context.getSharedPreferences("local-model", Context.MODE_PRIVATE) }
  @Volatile private var nextScan = 0L
  @Volatile private var cancelled = false
  @Volatile private var foreground = true

  private val supported by lazy {
    (Build.VERSION.SDK_INT >= 31 && ScanChip.supported(Build.SOC_MODEL)) ||
      ScanChip.supported(Build.HARDWARE) || ScanChip.supported(Build.BOARD)
  }

  private fun blocked(context: Context): String? {
    val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
    val battery = context.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
    return when {
      !foreground || !power.isInteractive -> "inactive"
      battery.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) !in 26..100 -> "battery"
      power.isPowerSaveMode -> "saver"
      Build.VERSION.SDK_INT >= 29 && power.currentThermalStatus != PowerManager.THERMAL_STATUS_NONE -> "heat"
      SystemClock.elapsedRealtime() < nextScan -> "cooldown"
      else -> null
    }
  }

  private fun cancelScan() {
    synchronized(guard) {
      cancelled = true
      runCatching { engine?.cancel() }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("VaultOcr")
    Function("available") { supported }
    Function("blocked") { blocked(context) }
    Function("cancel") { cancelScan() }
    Function("modelStatus") {
      mapOf("installed" to files.installed(), "bytes" to files.received().toDouble(),
        "size" to files.size.toDouble(), "compatible" to (Build.SUPPORTED_ABIS.firstOrNull() == "arm64-v8a" && Process.is64Bit()),
        "local" to prefs.getBoolean("local", false), "smart" to prefs.getBoolean("smart", false))
    }
    Function("select") { local: Boolean, smart: Boolean ->
      check((!local && !smart) || files.installed())
      prefs.edit().putBoolean("local", local).putBoolean("smart", smart).apply()
    }
    Function("remove") {
      check(!busy.get())
      check(files.remove())
      prefs.edit().clear().apply()
    }
    AsyncFunction("download") { promise: Promise ->
      launch(promise, 0L) {
        files.download { check(!cancelled && foreground) }
        "ready"
      }
    }
    AsyncFunction("generate") { prompt: String, jpeg: String?, promise: Promise ->
      launch(promise, 60000L) {
        check(files.installed() && prompt.length <= 12000)
        val memory = ActivityManager.MemoryInfo()
        (context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).getMemoryInfo(memory)
        if (memory.lowMemory || memory.availMem < 2_000_000_000L) error("memory")
        val runner = Gemma()
        synchronized(guard) {
          check(!cancelled)
          engine = runner
        }
        val bytes = jpeg?.let { Base64.decode(it, Base64.DEFAULT) }
        try { runner.run(files.model, prompt, bytes) }
        finally { bytes?.fill(0) }
      }
    }
    AsyncFunction("scan") { jpeg: String, promise: Promise ->
      launch(promise, 12000L) {
        check(supported)
        recognize(jpeg)
      }
    }
    OnActivityEntersBackground {
      foreground = false
      cancelScan()
    }
    OnActivityEntersForeground { foreground = true }
    OnDestroy { cancelScan() }
  }

  private fun launch(promise: Promise, limit: Long, task: () -> String) {
    if (!busy.compareAndSet(false, true)) {
      promise.reject("busy", "Another task is running.", null)
      return
    }
    cancelled = false
    val deadline = SystemClock.elapsedRealtime() + limit
    val watchdog = object : Runnable {
      override fun run() {
        synchronized(guard) {
          if (active !== this || cancelled) return
          if (blocked(context) != null || SystemClock.elapsedRealtime() >= deadline) cancelScan()
          else handler.postDelayed(this, 500)
        }
      }
    }
    if (limit > 0) {
      synchronized(guard) { active = watchdog }
      handler.postDelayed(watchdog, 500)
    }
    kotlin.concurrent.thread(name = "VaultLocalTask") {
      val result = runCatching {
        Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND)
        check(!cancelled && foreground)
        if (limit > 0) blocked(context)?.let { error(it) }
        val text = task()
        check(!cancelled && foreground)
        if (limit > 0) {
          check(SystemClock.elapsedRealtime() < deadline)
          nextScan = SystemClock.elapsedRealtime() + if (limit > 12000L) 2000L else 5000L
        }
        text
      }
      synchronized(guard) { active = null; engine = null }
      handler.removeCallbacks(watchdog)
      busy.set(false)
      result.fold({ promise.resolve(it) }, { failure ->
        val code = when {
          cancelled -> "stopped"
          failure.message in listOf("memory", "storage", "integrity", "heat", "battery", "saver", "cooldown") -> failure.message!!
          else -> "failed"
        }
        promise.reject(code, "Local processing did not finish.", null)
      })
    }
  }

  private fun recognize(jpeg: String): String {
    val bytes = Base64.decode(jpeg, Base64.DEFAULT)
    val bitmap = try {
      requireNotNull(BitmapFactory.decodeByteArray(bytes, 0, bytes.size))
    } finally { bytes.fill(0) }
    try {
      val image = InputImage.fromBitmap(bitmap, 0)
      val lines = linkedSetOf<String>()
      for (options in listOf(TextRecognizerOptions.DEFAULT_OPTIONS, DevanagariTextRecognizerOptions.Builder().build())) {
        if (cancelled) break
        val reader = TextRecognition.getClient(options)
        try {
          val result = Tasks.await(reader.process(image))
          for (block in result.textBlocks) for (line in block.lines) {
            if (options is TextRecognizerOptions || line.text.any { it in '\u0900'..'\u097f' }) lines.add(line.text)
          }
        } finally { reader.close() }
      }
      return lines.joinToString("\n")
    } finally { bitmap.recycle() }
  }
}
