package expo.modules.workoutlive

import android.content.Context
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject
import java.lang.ref.WeakReference

class WorkoutLiveModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("WorkoutLive")

    Events("onChange")

    OnCreate { current = WeakReference(this@WorkoutLiveModule) }

    OnDestroy {
      if (current?.get() === this@WorkoutLiveModule) current = null
    }

    Function("update") { state: Map<String, Any?> ->
      WorkoutLive.apply(context, LiveWorkout.fromJson(JSONObject(state)))
    }

    Function("stop") {
      WorkoutLive.apply(context, null)
    }

    Function("getState") {
      WorkoutLive.read(context)?.toMap()
    }
  }

  companion object {
    /** The module of the running app, if any, so the receiver can tell JS about button presses. */
    private var current: WeakReference<WorkoutLiveModule>? = null

    fun changed(state: LiveWorkout?) {
      current?.get()?.sendEvent("onChange", mapOf("state" to state?.toMap()))
    }
  }
}
