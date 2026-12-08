/**
 * The home screen wallpaper's main colors, read from Android's WallpaperManager
 * (API 27+, no permission). Material You seeds its palette from them, because
 * some skins (HyperOS, MIUI) keep `system_accent1_*` on the AOSP default blue.
 *
 * Only Android has a native side. On iOS, in tests, and in an APK built before
 * this module, `getColors` returns `null`.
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
};
