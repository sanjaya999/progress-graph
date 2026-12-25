package expo.modules.callservice

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper

enum class Route(val key: String) { BLUETOOTH("bluetooth"), WIRED("wired"), EARPIECE("earpiece"), SPEAKER("speaker") }

/** An ordinary phone call. Other apps learn of it only through this mode. */
internal object PhoneCall {
  fun isOn(audio: AudioManager) = audio.mode == AudioManager.MODE_IN_CALL

  fun isOnOrRinging(context: Context) =
    context.getSystemService(AudioManager::class.java).let { isOn(it) || it.mode == AudioManager.MODE_RINGTONE }
}

/** Where a call is heard: Bluetooth or a headset when there is one, else the speaker for video and the ear for voice. */
class CallAudio(private val context: Context, private val onChange: () -> Unit, private val onPhoneCall: (Boolean) -> Unit) {
  private val audio = context.getSystemService(AudioManager::class.java)
  private val handler = Handler(Looper.getMainLooper())
  private var isOn = false
  private var isVideo = false
  private var chosen: Route? = null
  private var known: Set<Route> = emptySet()
  private var focus: AudioFocusRequest? = null

  var current: Route = Route.EARPIECE
    private set

  private var isPhoneCall = false
  private val watch = object : Runnable {
    override fun run() {
      if (!isOn) return
      val isNow = PhoneCall.isOn(audio)
      if (isNow != isPhoneCall) {
        isPhoneCall = isNow
        onPhoneCall(isNow)
        if (!isNow) begin()
      }
      handler.postDelayed(this, WATCH_MS)
    }
  }

  private val devices = object : AudioDeviceCallback() {
    override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>) = refresh()
    override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>) = refresh()
  }

  fun start(video: Boolean) {
    if (isOn) return
    isOn = true
    isVideo = video
    chosen = null
    // The phone call keeps the sound until it ends.
    if (!PhoneCall.isOn(audio)) begin()
    audio.registerAudioDeviceCallback(devices, handler)
    handler.post(watch)
  }

  private fun begin() {
    if (focus == null) requestFocus()
    audio.mode = AudioManager.MODE_IN_COMMUNICATION
    known = routes().keys
    apply()
  }

  fun stop() {
    if (!isOn) return
    isOn = false
    audio.unregisterAudioDeviceCallback(devices)
    handler.removeCallbacks(watch)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      audio.clearCommunicationDevice()
    } else {
      legacy(null)
    }
    if (!PhoneCall.isOn(audio)) audio.mode = AudioManager.MODE_NORMAL
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) focus?.let(audio::abandonAudioFocusRequest)
    focus = null
  }

  fun choose(route: Route) {
    if (!isOn || route !in routes()) return
    chosen = route
    apply()
  }

  /** Each way to listen now, with the name of a headset. */
  fun routes(): Map<Route, String?> {
    val found = sortedMapOf<Route, String?>()
    val list = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      audio.availableCommunicationDevices
    } else {
      audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).toList()
    }
    for (device in list) {
      val route = routeOf(device) ?: continue
      if (route !in found) found[route] = if (route == Route.BLUETOOTH) device.productName?.toString() else null
    }
    return found
  }

  private fun routeOf(device: AudioDeviceInfo): Route? = when (device.type) {
    AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_HEARING_AID -> Route.BLUETOOTH
    AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET -> Route.WIRED
    AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> Route.EARPIECE
    AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> Route.SPEAKER
    else -> null
  }

  private fun refresh() {
    if (!isOn) return
    val now = routes().keys
    // Something plugged in or paired during the call is meant to be used; one that went away cannot be.
    val isNew = (now - known).any { it == Route.BLUETOOTH || it == Route.WIRED }
    // The set is sorted, and a sorted set throws when it is asked for null.
    if (isNew || chosen?.let { it in now } == false) chosen = null
    if (now != known) {
      known = now
      if (!isPhoneCall) apply()
    }
  }

  private fun apply() {
    val available = routes().keys
    val wanted = if (isVideo) {
      listOf(Route.BLUETOOTH, Route.WIRED, Route.SPEAKER, Route.EARPIECE)
    } else {
      listOf(Route.BLUETOOTH, Route.WIRED, Route.EARPIECE, Route.SPEAKER)
    }
    val route = chosen ?: wanted.firstOrNull { it in available } ?: Route.SPEAKER
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      audio.availableCommunicationDevices.firstOrNull { routeOf(it) == route }?.let { runCatching { audio.setCommunicationDevice(it) } }
    } else {
      legacy(route)
    }
    current = route
    onChange()
  }

  @Suppress("DEPRECATION")
  private fun legacy(route: Route?) {
    runCatching {
      if (route == Route.BLUETOOTH) {
        audio.isSpeakerphoneOn = false
        audio.startBluetoothSco()
        audio.isBluetoothScoOn = true
      } else {
        if (audio.isBluetoothScoOn) {
          audio.isBluetoothScoOn = false
          audio.stopBluetoothSco()
        }
        audio.isSpeakerphoneOn = route == Route.SPEAKER
      }
    }
  }

  /** Music pauses for the call and comes back after it. */
  private fun requestFocus() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        .setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build(),
        )
        .build()
        .also(audio::requestAudioFocus)
    } else {
      @Suppress("DEPRECATION")
      audio.requestAudioFocus(null, AudioManager.STREAM_VOICE_CALL, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
    }
  }

  private companion object {
    const val WATCH_MS = 1_000L
  }
}
