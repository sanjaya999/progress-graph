package expo.modules.wallpapercolors

import android.app.WallpaperManager
import android.appwidget.AppWidgetManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.res.Configuration
import android.content.res.Resources
import android.graphics.Color
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class WallpaperColorsModule : Module() {
  private var themeWatcher: BroadcastReceiver? = null

  override fun definition() = ModuleDefinition {
    Name("WallpaperColors")

    Function("getColors") {
      appContext.reactContext?.let(::read)
    }

    Function("isSystemDark") {
      isSystemDark()
    }

    OnCreate {
      appContext.reactContext?.applicationContext?.let { watchTheme(it) }
    }

    OnDestroy {
      val context = appContext.reactContext?.applicationContext
      val watcher = themeWatcher
      themeWatcher = null
      if (context != null && watcher != null) {
        try {
          context.unregisterReceiver(watcher)
        } catch (e: Exception) {
          // Already gone with the process.
        }
      }
    }
  }

  /**
   * Redraws the home screen widgets when the device switches between light and dark, while
   * this process lives. Widgets bake their colors in when drawn, and Android sends this
   * broadcast only to receivers registered at runtime; the periodic update and opening the
   * app catch a switch made while the process was gone.
   */
  private fun watchTheme(context: Context) {
    if (themeWatcher != null) return
    var dark = isSystemDark()
    val watcher = object : BroadcastReceiver() {
      override fun onReceive(context: Context, intent: Intent) {
        val now = isSystemDark()
        if (now == dark) return
        dark = now
        redrawWidgets(context)
      }
    }
    val filter = IntentFilter(Intent.ACTION_CONFIGURATION_CHANGED)
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        context.registerReceiver(watcher, filter, Context.RECEIVER_EXPORTED)
      } else {
        context.registerReceiver(watcher, filter)
      }
      themeWatcher = watcher
    } catch (e: Exception) {
      // Widgets still follow the theme on their next update.
    }
  }
}

/**
 * The device's own dark mode. The app's in-app theme overrides the configuration its
 * activities see, so read the system resources, which that override never touches.
 */
private fun isSystemDark(): Boolean =
  (Resources.getSystem().configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES

/** Asks each of this app's widget providers to update every widget it has placed. */
private fun redrawWidgets(context: Context) {
  if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
  try {
    val manager = AppWidgetManager.getInstance(context)
    for (info in manager.getInstalledProvidersForPackage(context.packageName, null)) {
      val ids = manager.getAppWidgetIds(info.provider)
      if (ids.isEmpty()) continue
      context.sendBroadcast(
        Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE)
          .setComponent(info.provider)
          .putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids),
      )
    }
  } catch (e: Exception) {
    // The next periodic update redraws them.
  }
}

/**
 * The home screen wallpaper's main colors, straight from the wallpaper itself rather than the
 * system_accent resources, which some skins (HyperOS, MIUI) leave on the AOSP default blue.
 * Needs no permission. Null before Android 8.1, for a live wallpaper that reports no colors,
 * or if the wallpaper service fails.
 */
private fun read(context: Context): Map<String, String?>? {
  if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O_MR1) return null
  return try {
    val colors = WallpaperManager.getInstance(context).getWallpaperColors(WallpaperManager.FLAG_SYSTEM)
      ?: return null
    mapOf(
      "primary" to hex(colors.primaryColor),
      "secondary" to colors.secondaryColor?.let(::hex),
      "tertiary" to colors.tertiaryColor?.let(::hex),
    )
  } catch (e: Exception) {
    null
  }
}

private fun hex(color: Color): String = String.format("#%06X", color.toArgb() and 0xFFFFFF)
