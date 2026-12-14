package expo.modules.screentime

import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Focus Shield for JS: sessions, bedtime, the paused-app list, history and the permissions it needs. */
class FocusShieldModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("FocusShield")

    /** Reconciles first, so a session that ran out while the app was closed is already in history. */
    Function("getState") {
      FocusShield.reconcile(context)
      val session = FocusShield.session(context)
      val bed = FocusShield.bedtime(context)
      mapOf(
        "session" to session?.let { mapOf("start" to it.start.toDouble(), "end" to it.end.toDouble()) },
        "bedtime" to mapOf(
          "enabled" to bed.enabled,
          "startMinute" to bed.startMinute,
          "endMinute" to bed.endMinute,
          "skipUntil" to bed.skipUntil.toDouble(),
        ),
        "added" to FocusShield.added(context).toList(),
        "removed" to FocusShield.removed(context).toList(),
        "overlay" to Settings.canDrawOverlays(context),
        "xiaomi" to xiaomi(),
      )
    }

    Function("history") { FocusShield.history(context) }

    Function("start") { durationMs: Double, url: String -> FocusShield.start(context, durationMs.toLong(), url) }

    Function("end") { FocusShield.end(context) }

    Function("setBedtime") { enabled: Boolean, startMinute: Int, endMinute: Int, url: String ->
      FocusShield.setBedtime(context, enabled, startMinute, endMinute, url)
    }

    Function("setApps") { added: List<String>, removed: List<String> -> FocusShield.setApps(context, added, removed) }

    /** Every app with a launcher icon, apart from this one. */
    Function("launchableApps") {
      val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
      context.packageManager.queryIntentActivities(launcher, 0)
        .map { it.activityInfo.packageName }
        .filter { it != context.packageName }
        .distinct()
    }

    Function("openOverlaySettings") {
      val pkg = context.packageName
      // HyperOS and MIUI also list it under their own permission editor.
      tryStart(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$pkg"))) ||
        tryStart(Intent("miui.intent.action.APP_PERM_EDITOR").putExtra("extra_pkgname", pkg)) ||
        tryStart(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION))
    }

    /** HyperOS's per-app battery saver, where "No restrictions" keeps the service alive; app info elsewhere. */
    Function("openBatterySettings") {
      val pkg = context.packageName
      val label = context.applicationInfo.loadLabel(context.packageManager).toString()
      val miui = Intent()
        .setComponent(ComponentName("com.miui.powerkeeper", "com.miui.powerkeeper.ui.HiddenAppsConfigActivity"))
        .putExtra("package_name", pkg)
        .putExtra("package_label", label)
      val opened = xiaomi() && tryStart(miui)
      opened || tryStart(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", pkg, null)))
    }
  }

  private fun xiaomi(): Boolean =
    listOf(Build.MANUFACTURER, Build.BRAND).any { it.lowercase() in setOf("xiaomi", "redmi", "poco") }

  private fun tryStart(intent: Intent): Boolean =
    try {
      context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      true
    } catch (_: ActivityNotFoundException) {
      false
    } catch (_: SecurityException) {
      // Not exported on this build of the skin.
      false
    }
}
