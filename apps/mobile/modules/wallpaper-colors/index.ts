/**
 * The home screen wallpaper's main colors, read from Android's WallpaperManager
 * (API 27+, no permission). Material You seeds its palette from them, because
 * some skins (HyperOS, MIUI) keep `system_accent1_*` on the AOSP default blue.
 *
 * The module also reports the device's own dark mode, which the app's in-app
 * theme hides from `Appearance`, and redraws the home screen widgets when it
 * changes while the app's process is alive.
 *
 * Only Android has a native side. On iOS, in tests, and in an APK built before
 * this module, `getColors` and `isSystemDark` return `null`.
 */
import { requireOptionalNativeModule } from 'expo';

export interface WallpaperSwatches {
  /** `#RRGGBB`. */
  primary: string;
  secondary: string | null;
  tertiary: string | null;
}

interface WallpaperColorsNative {
  getColors(): WallpaperSwatches | null;
  /** Absent from APKs built before 1.1.14. */
  isSystemDark?: () => boolean;
}

const native = requireOptionalNativeModule<WallpaperColorsNative>('WallpaperColors');

export const WallpaperColors = {
  getColors(): WallpaperSwatches | null {
    try {
      return native?.getColors() ?? null;
    } catch {
      return null;
    }
  },
  isSystemDark(): boolean | null {
    try {
      return native?.isSystemDark?.() ?? null;
    } catch {
      return null;
    }
  },
};
