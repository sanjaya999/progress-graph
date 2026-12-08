package expo.modules.wallpapercolors

import android.app.WallpaperManager
import android.content.Context
import android.graphics.Color
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class WallpaperColorsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("WallpaperColors")

    Function("getColors") {
      appContext.reactContext?.let(::read)
    }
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
