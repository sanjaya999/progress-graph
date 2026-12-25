package expo.modules.callservice

import android.content.Intent
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/** The notification's Decline button. It tells the caller without opening the app. */
class DeclineCallService : HeadlessJsTaskService() {
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    IncomingCall.stop(this)
    LockScreen.release()
    super.onStartCommand(intent, flags, startId)
    return START_NOT_STICKY
  }

  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig? {
    val callId = intent?.getStringExtra(IncomingCall.EXTRA_CALL) ?: return null
    val data = Arguments.createMap().apply {
      putString("callId", callId)
      putString("conversationId", intent.getStringExtra(IncomingCall.EXTRA_CONVERSATION))
    }
    return HeadlessJsTaskConfig("CallDecline", data, 25_000L, true)
  }
}
