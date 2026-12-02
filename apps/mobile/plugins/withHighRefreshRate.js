const { withMainActivity } = require('@expo/config-plugins');

const REFRESH_RATE_SNIPPET = `
    // Request the display's highest supported refresh rate (90Hz / 120Hz / 144Hz)
    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.M) {
      val currentDisplay = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.R) {
        display
      } else {
        @Suppress("DEPRECATION")
        windowManager.defaultDisplay
      }
      currentDisplay?.let { d ->
        val currentMode = d.mode
        val bestMode = d.supportedModes
          .filter { it.physicalWidth == currentMode.physicalWidth && it.physicalHeight == currentMode.physicalHeight }
          .maxByOrNull { it.refreshRate }
        if (bestMode != null && bestMode.modeId != currentMode.modeId) {
          val params = window.attributes
          params.preferredDisplayModeId = bestMode.modeId
          window.attributes = params
        }
      }
    }`;

module.exports = function withHighRefreshRate(config) {
  return withMainActivity(config, (cfg) => {
    let contents = cfg.modResults.contents;
    if (!contents.includes('preferredDisplayModeId')) {
      contents = contents.replace(
        /super\.onCreate\(([^)]*)\)/,
        `super.onCreate($1)${REFRESH_RATE_SNIPPET}`,
      );
      cfg.modResults.contents = contents;
    }
    return cfg;
  });
};
