const { withMainActivity } = require('expo/config-plugins');

const REFRESH_RATE_CALL = `
    applyMaxRefreshRate()`;

const REFRESH_RATE_METHODS = `
  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) {
      applyMaxRefreshRate()
    }
  }

  // Request the display's highest supported refresh rate (90Hz / 120Hz / 144Hz) globally
  private fun applyMaxRefreshRate() {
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
        if (bestMode != null) {
          val params = window.attributes
          if (params.preferredDisplayModeId != bestMode.modeId || params.preferredRefreshRate != bestMode.refreshRate) {
            params.preferredDisplayModeId = bestMode.modeId
            params.preferredRefreshRate = bestMode.refreshRate
            window.attributes = params
          }
        }
      }
    }
  }
`;

module.exports = function withHighRefreshRate(config) {
  return withMainActivity(config, (cfg) => {
    let contents = cfg.modResults.contents;
    if (!contents.includes('applyMaxRefreshRate')) {
      contents = contents.replace(
        /super\.onCreate\(([^)]*)\)/,
        `super.onCreate($1)${REFRESH_RATE_CALL}`,
      );
      const lastBrace = contents.lastIndexOf('}');
      if (lastBrace !== -1) {
        contents = `${contents.slice(0, lastBrace)}${REFRESH_RATE_METHODS}}\n`;
      }
      cfg.modResults.contents = contents;
    }
    return cfg;
  });
};
