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
import com.googlecode.tesseract.android.TessBaseAPI
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

class VaultOcrModule : Module() {
  private val handler = Handler(Looper.getMainLooper())
  private val guard = Any()
  private var active: Runnable? = null
  private var engine: TessBaseAPI? = null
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
      engine?.stop()
    }
  }

  override fun definition() = ModuleDefinition {
    Name("VaultOcr")
    Function("available") { supported }
    Function("blocked") { appContext.reactContext?.let { blocked(it) } }
    Function("cancel") { cancelScan() }
    OnActivityEntersBackground {
      foreground = false
      cancelScan()
    }
    OnActivityEntersForeground { foreground = true }
    OnDestroy { cancelScan() }
    AsyncFunction("scan") { jpeg: String ->
      val context = requireNotNull(appContext.reactContext)
      scan(context, jpeg)
    }
  }

  @Synchronized
  private fun scan(context: Context, jpeg: String): String {
    cancelled = false
    if (!supported || blocked(context) != null) return ""
    val deadline = SystemClock.elapsedRealtime() + 8000
    val watchdog = object : Runnable {
      override fun run() {
        synchronized(guard) {
          if (active !== this || cancelled) return
          if (blocked(context) != null || SystemClock.elapsedRealtime() >= deadline) cancelScan()
          else handler.postDelayed(this, 250)
        }
      }
    }
    synchronized(guard) { active = watchdog }
    handler.postDelayed(watchdog, 250)
    try {
      val text = recognize(context, jpeg)
      return if (!cancelled && blocked(context) == null && SystemClock.elapsedRealtime() < deadline) text else ""
    } finally {
      synchronized(guard) { active = null }
      handler.removeCallbacks(watchdog)
      nextScan = SystemClock.elapsedRealtime() + 5000
    }
  }

  private fun recognize(context: Context, jpeg: String): String {
    val root = File(context.noBackupFilesDir, "vault-ocr-87416418")
    val data = File(root, "tessdata")
    check(data.isDirectory || data.mkdirs())
    for (name in listOf("eng.traineddata", "nep.traineddata")) {
      val target = File(data, name)
      if (target.isFile) continue
      val tmp = File(data, "$name.tmp")
      context.assets.open("vaultmodels/$name").use { input ->
        tmp.outputStream().use { output -> input.copyTo(output) }
      }
      check(tmp.renameTo(target))
    }
    if (cancelled) return ""
    val bytes = Base64.decode(jpeg, Base64.DEFAULT)
    val bitmap = try {
      requireNotNull(BitmapFactory.decodeByteArray(bytes, 0, bytes.size))
    } finally {
      bytes.fill(0)
    }
    try {
      val tess = TessBaseAPI()
      try {
        check(tess.init(root.absolutePath, "eng+nep"))
        tess.setPageSegMode(TessBaseAPI.PageSegMode.PSM_SINGLE_BLOCK)
        tess.setImage(bitmap)
        synchronized(guard) {
          if (cancelled || blocked(context) != null) return ""
          engine = tess
        }
        // Only the monitored recognition entry point honors stop(). Read its cached result.
        if (tess.getHOCRText(0).isNullOrBlank() || cancelled) return ""
        return tess.getUTF8Text().orEmpty()
      } finally {
        synchronized(guard) { engine = null }
        tess.recycle()
      }
    } finally {
      bitmap.recycle()
    }
  }
}
