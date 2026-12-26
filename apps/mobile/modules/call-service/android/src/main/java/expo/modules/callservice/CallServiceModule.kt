package expo.modules.callservice

import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.lang.ref.WeakReference

class RingInput : Record {
  @Field val callId: String = ""
  @Field val conversationId: String = ""
  @Field val title: String = ""
  @Field val video: Boolean = false
  @Field val until: Double = 0.0

  fun toCall() = RingingCall(callId, conversationId, title, video, until.toLong())
}

class OngoingInput : Record {
  @Field val title: String = ""
  @Field val video: Boolean = false
  @Field val answeredAt: Double? = null
  @Field val camera: Boolean = false

  fun toCall() = OngoingCall(title, video, answeredAt?.toLong(), camera)
}

class CallServiceModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  private var audio: CallAudio? = null
  private var proximity: PowerManager.WakeLock? = null
  private var isObserved = false

  override fun definition() = ModuleDefinition {
    Name("CallService")

    Events("onAction", "onRoutes", "onPhoneCall")

    OnCreate {
      current = WeakReference(this@CallServiceModule)
      appContext.reactContext?.let(IncomingCall::createChannel)
    }

    OnStartObserving { isObserved = true }
    OnStopObserving { isObserved = false }

    OnDestroy {
      if (current?.get() === this@CallServiceModule) current = null
      audio?.stop()
      setProximity(false)
      Ringer.stop()
      Ringer.setRingback(false)
      // JS starts over without the call, so nothing would stop its service and notification.
      Handler(Looper.getMainLooper()).post { OngoingCallService.stop() }
    }

    // Ringing -----------------------------------------------------------------

    /** Rings through a notification, for when the app is not on screen. */
    Function("showIncoming") { call: RingInput ->
      Ringer.stop()
      IncomingCall.show(context, call.toCall())
    }

    /** Rings from the app itself. */
    Function("ringInApp") { call: RingInput ->
      IncomingCall.remember(context, call.toCall())
      IncomingCall.hide(context)
      Ringer.start(context)
    }

    Function("stopRinging") { IncomingCall.stop(context) }

    /** The call this phone rings for, which a process started by the notification has to learn. */
    Function("getRinging") { IncomingCall.current(context)?.toMap() }

    Function("takeAction") { CallActions.take()?.let { mapOf("type" to it.type, "callId" to it.callId) } }

    Function("setRingback") { on: Boolean -> Ringer.setRingback(on) }

    // During a call -----------------------------------------------------------

    AsyncFunction("showOngoing") { call: OngoingInput ->
      OngoingCallService.update(context, call.toCall())
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("stopOngoing") {
      OngoingCallService.stop()
    }.runOnQueue(Queues.MAIN)

    Function("startAudio") { video: Boolean ->
      val routes = audio ?: CallAudio(
        context,
        onChange = { sendEvent("onRoutes", describeRoutes()) },
        onPhoneCall = { on -> sendEvent("onPhoneCall", mapOf("on" to on)) },
      ).also { audio = it }
      routes.start(video)
    }

    Function("stopAudio") {
      val ended = audio
      audio = null
      ended?.stop()
    }

    Function("getRoutes") { describeRoutes() }

    Function("chooseRoute") { key: String ->
      Route.entries.firstOrNull { it.key == key }?.let { audio?.choose(it) }
    }

    /** Turns the screen off at the ear. */
    Function("setProximity") { on: Boolean -> setProximity(on) }

    /** Battery saver, or a phone hot enough that Android slows it down. */
    Function("isStrained") {
      val power = context.getSystemService(PowerManager::class.java)
      val isHot = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && power.currentThermalStatus >= PowerManager.THERMAL_STATUS_SEVERE
      power.isPowerSaveMode || isHot
    }

    // The lock screen ---------------------------------------------------------

    Function("callScreenShown") { LockScreen.uncover() }

    Function("callScreenGone") { LockScreen.release() }
  }

  private fun describeRoutes(): Map<String, Any?> {
    val routes = audio
    return mapOf(
      "current" to routes?.current?.key,
      "routes" to routes?.routes().orEmpty().map { (route, name) -> mapOf("type" to route.key, "name" to name) },
    )
  }

  private fun setProximity(on: Boolean) {
    val held = proximity
    if (on == (held != null)) return
    if (held != null) {
      proximity = null
      runCatching { held.release(PowerManager.RELEASE_FLAG_WAIT_FOR_NO_PROXIMITY) }
      return
    }
    val power = appContext.reactContext?.getSystemService(PowerManager::class.java) ?: return
    if (!power.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) return
    proximity = power.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "progressgraph:ear").apply {
      setReferenceCounted(false)
      // Longer than a call, so a crash cannot leave it on for ever.
      acquire(6 * 60 * 60_000L)
    }
  }

  companion object {
    private var current: WeakReference<CallServiceModule>? = null

    /** Tells JS at once when it listens. False means nobody heard. */
    fun send(type: String, callId: String?): Boolean {
      val module = current?.get()?.takeIf { it.isObserved } ?: return false
      return runCatching { module.sendEvent("onAction", mapOf("type" to type, "callId" to callId)) }.isSuccess
    }
  }
}
