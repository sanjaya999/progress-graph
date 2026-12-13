package expo.modules.workoutlive

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** The notification's Rest, Stop, Reset and +15 s buttons, and the end-of-rest alarm. None of them opens the app. */
class WorkoutLiveReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == WorkoutLive.ACTION_REST_OVER) {
      // Keeps the process alive while the chime plays.
      val pending = goAsync()
      WorkoutLive.restOver(context) { pending.finish() }
      return
    }
    if (intent.action == WorkoutLive.ACTION_END) {
      WorkoutLive.apply(context, null)
      WorkoutLiveModule.changed(null)
      return
    }
    val state = WorkoutLive.read(context) ?: return
    val next = WorkoutLive.press(state, intent.action, System.currentTimeMillis()) ?: return
    WorkoutLive.apply(context, next)
    WorkoutLiveModule.changed(next)
  }
}
