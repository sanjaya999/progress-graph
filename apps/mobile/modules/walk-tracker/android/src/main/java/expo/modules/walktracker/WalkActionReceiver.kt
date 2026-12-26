package expo.modules.walktracker

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Handles Pause, Resume and Finish taps from the live walk notification. */
class WalkActionReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      ACTION_PAUSE -> {
        WalkRecordingService.pause(context)
        WalkTrackerModule.emitAction("pause")
      }
      ACTION_RESUME -> {
        WalkRecordingService.resume(context)
        WalkTrackerModule.emitAction("resume")
      }
      ACTION_FINISH -> {
        // Pause recording immediately so distance stops accumulating while JS saves the walk.
        WalkRecordingService.pause(context)
        WalkTrackerModule.emitAction("finish")
      }
    }
  }

  companion object {
    const val ACTION_PAUSE = "expo.modules.walktracker.ACTION_PAUSE"
    const val ACTION_RESUME = "expo.modules.walktracker.ACTION_RESUME"
    const val ACTION_FINISH = "expo.modules.walktracker.ACTION_FINISH"
  }
}
