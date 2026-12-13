package expo.modules.screentime

import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.drawable.Drawable
import android.net.Uri
import android.os.Build
import android.os.Process
import android.provider.Settings
import android.util.Base64
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream

/**
 * Reads Android's own usage record (Settings → Usage access) for the Screen time screen.
 * It hands JS the raw foreground, screen and lock events; src/lib/screenTime.ts turns
 * them into visits and totals, so the arithmetic is tested without a phone.
 */
class ScreenTimeModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("ScreenTime")

    Function("hasAccess") { hasAccess(context) }

    Function("openAccessSettings") {
      val withPackage = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS, Uri.parse("package:${context.packageName}"))
      // Some skins have no per-app page and throw; their list page still works.
      if (!start(withPackage)) start(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS))
    }

    Function("openAppInfo") { packageName: String ->
      start(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)))
    }

    AsyncFunction("events") { start: Double, end: Double -> readEvents(start.toLong(), end.toLong()) }

    AsyncFunction("apps") { packageNames: List<String> -> packageNames.associateWith { appInfo(it) } }

    Function("hiddenPackages") { hiddenPackages(context) }

    Function("getDailyLimit") { ScreenTimeLimit.limit(context)?.toDouble() }

    Function("getLimitScope") { ScreenTimeLimit.scope(context) }

    /** Null clears it. `url` opens when the limit notification is tapped. */
    Function("setDailyLimit") { limitMs: Double?, url: String, scope: String ->
      ScreenTimeLimit.set(context, limitMs?.toLong(), url, scope)
    }

    /** Categories only, without the icons `apps` draws: cheap enough for launch. */
    Function("categories") { packageNames: List<String> -> packageNames.associateWith { category(context, it) } }
  }

  private fun start(intent: Intent): Boolean =
    try {
      context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      true
    } catch (_: ActivityNotFoundException) {
      false
    }

  private fun readEvents(start: Long, end: Long): Map<String, Any> {
    val manager = context.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
    val events = manager.queryEvents(start, end)
    val event = UsageEvents.Event()
    val types = ArrayList<Int>()
    val times = ArrayList<Double>()
    val packages = ArrayList<Int>()
    val classes = ArrayList<Int>()
    val packageNames = ArrayList<String>()
    val classNames = ArrayList<String>()
    val packageIndex = HashMap<String, Int>()
    val classIndex = HashMap<String, Int>()
    while (events.hasNextEvent()) {
      events.getNextEvent(event)
      if (event.eventType !in KEPT) continue
      val packageName = event.packageName ?: ""
      val className = event.className ?: ""
      types.add(event.eventType)
      times.add(event.timeStamp.toDouble())
      packages.add(packageIndex.getOrPut(packageName) { packageNames.add(packageName); packageNames.size - 1 })
      classes.add(classIndex.getOrPut(className) { classNames.add(className); classNames.size - 1 })
    }
    return mapOf(
      "types" to types,
      "times" to times,
      "packages" to packages,
      "classes" to classes,
      "packageNames" to packageNames,
      "classNames" to classNames,
    )
  }

  private fun appInfo(packageName: String): Map<String, Any?> {
    val manager = context.packageManager
    return try {
      val info = manager.getApplicationInfo(packageName, 0)
      val category = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) info.category else ApplicationInfo.CATEGORY_UNDEFINED
      mapOf(
        "label" to manager.getApplicationLabel(info).toString(),
        "icon" to iconUri(manager.getApplicationIcon(info)),
        "category" to category,
      )
    } catch (_: PackageManager.NameNotFoundException) {
      // Uninstalled since: keep its time, show its package name.
      mapOf("label" to null, "icon" to null, "category" to -1)
    }
  }

  private fun iconUri(drawable: Drawable): String {
    val bitmap = Bitmap.createBitmap(ICON_PX, ICON_PX, Bitmap.Config.ARGB_8888)
    drawable.setBounds(0, 0, ICON_PX, ICON_PX)
    drawable.draw(Canvas(bitmap))
    val out = ByteArrayOutputStream()
    bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
    bitmap.recycle()
    return "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
  }

  companion object {
    private const val ICON_PX = 96

    /** Resumed, paused, stopped, screen on/off, keyguard shown/hidden, shutdown, startup. */
    private val KEPT = setOf(1, 2, 23, 15, 16, 17, 18, 26, 27)

    /** `ApplicationInfo.category`, or -1 when the app declares none or is gone. */
    fun category(context: Context, packageName: String): Int =
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.packageManager.getApplicationInfo(packageName, 0).category
        } else {
          ApplicationInfo.CATEGORY_UNDEFINED
        }
      } catch (_: PackageManager.NameNotFoundException) {
        ApplicationInfo.CATEGORY_UNDEFINED
      }

    /** Launchers and system UI: time on them is not time in an app. */
    fun hiddenPackages(context: Context): List<String> {
      val home = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
      val launchers = context.packageManager.queryIntentActivities(home, 0).map { it.activityInfo.packageName }
      return (launchers + listOf("android", "com.android.systemui")).distinct()
    }

    fun hasAccess(context: Context): Boolean {
      val ops = context.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
      val mode =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
        } else {
          @Suppress("DEPRECATION")
          ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
        }
      return if (mode == AppOpsManager.MODE_DEFAULT) {
        context.checkCallingOrSelfPermission(android.Manifest.permission.PACKAGE_USAGE_STATS) == PackageManager.PERMISSION_GRANTED
      } else {
        mode == AppOpsManager.MODE_ALLOWED
      }
    }
  }
}
