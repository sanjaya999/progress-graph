package expo.modules.callservice

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener

/** Reads the notification's buttons as the app's screen opens, before JS runs. */
class CallServicePackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context): List<ReactActivityLifecycleListener> =
    listOf(CallActivityListener(activityContext))
}

private class CallActivityListener(activityContext: Context) : ReactActivityLifecycleListener {
  // Expo makes this inside the activity's constructor, before Android gives it a context.
  private val context by lazy { activityContext.applicationContext }

  override fun onCreate(activity: Activity, savedInstanceState: Bundle?) {
    LockScreen.attach(activity)
    LockScreen.allowNew(context, activity)
    CallActions.read(context, activity.intent)
  }

  override fun onContentChanged(activity: Activity) = LockScreen.coverNew(context, activity)

  override fun onResume(activity: Activity) = LockScreen.releaseIfOver(context)

  override fun onNewIntent(intent: Intent): Boolean {
    CallActions.read(context, intent)
    return false
  }

  override fun onDestroy(activity: Activity) = LockScreen.detach(activity)
}

/** What was pressed outside the app, kept until JS asks. */
object CallActions {
  data class Action(val type: String, val callId: String?)

  private var pending: Action? = null

  fun read(context: Context, intent: Intent?) {
    val type = when (intent?.action) {
      IncomingCall.ACTION_ANSWER -> "answer"
      IncomingCall.ACTION_SHOW -> "show"
      OngoingCallService.ACTION_OPEN -> "open"
      else -> return
    }
    val callId = intent.getStringExtra(IncomingCall.EXTRA_CALL)
    if (type != "open") {
      // The screen is open to other apps, so only this app's own buttons count.
      val ringing = IncomingCall.current(context) ?: return
      if (ringing.callId != callId || ringing.token != intent.getStringExtra(IncomingCall.EXTRA_TOKEN)) return
    }
    if (type == "answer") IncomingCall.hide(context)
    if (!CallServiceModule.send(type, callId)) pending = Action(type, callId)
  }

  fun take(): Action? = pending.also { pending = null }
}
