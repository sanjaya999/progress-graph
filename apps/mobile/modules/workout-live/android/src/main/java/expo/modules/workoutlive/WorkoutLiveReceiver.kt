package expo.modules.workoutlive

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** The notification's +15 s and Skip buttons, and the end-of-rest alarm. None of them opens the app. */
class WorkoutLiveReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == WorkoutLive.ACTION_REST_OVER) {
      WorkoutLive.restOver(context)
      return
    }
    val state = WorkoutLive.read(context) ?: return
    val rest = state.rest ?: return
    val now = System.currentTimeMillis()
    if (!state.resting(now)) return
    val endsAt = when (intent.action) {
      WorkoutLive.ACTION_ADD -> rest.endsAt + WorkoutLive.STEP_MS
      WorkoutLive.ACTION_SKIP -> now
      else -> return
    }
    // Skipping keeps the rest with an end in the past, so JS can tell which rest it was.
    val next = state.copy(rest = rest.copy(endsAt = endsAt))
    WorkoutLive.apply(context, next)
    WorkoutLiveModule.changed(next)
  }
}
