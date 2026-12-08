package expo.modules.workoutlive

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Build
import android.os.Handler
import android.os.Looper

/**
 * The short chime when a rest ends. It plays apart from the "Rest over"
 * notification, so a muted or blocked notification channel doesn't hide the
 * end of a rest. Music ducks for it instead of stopping.
 */
object RestChime {
  /** Far longer than the clip; frees the receiver if playback never reports back. */
  private const val TIMEOUT_MS = 5_000L

  private val attributes: AudioAttributes = AudioAttributes.Builder()
    .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
    .build()

  /** Plays once, then calls `done` exactly once. Silent ringer mode or a refused audio focus (a call) skips it. */
  fun play(context: Context, done: () -> Unit) {
    val audio = context.getSystemService(AudioManager::class.java)
    val sound = context.resources.getIdentifier("rest_chime", "raw", context.packageName)
    if (audio == null || sound == 0 || audio.ringerMode == AudioManager.RINGER_MODE_SILENT) {
      done()
      return
    }

    val focus = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK).setAudioAttributes(attributes).build()
    } else {
      null
    }
    val granted = if (focus != null) {
      audio.requestAudioFocus(focus)
    } else {
      @Suppress("DEPRECATION")
      audio.requestAudioFocus(null, AudioManager.STREAM_NOTIFICATION, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
    }
    if (granted != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
      done()
      return
    }

    val handler = Handler(Looper.getMainLooper())
    var player: MediaPlayer? = null
    var finished = false
    lateinit var timeout: Runnable
    fun finish() {
      if (finished) return
      finished = true
      handler.removeCallbacks(timeout)
      player?.release()
      if (focus != null) {
        audio.abandonAudioFocusRequest(focus)
      } else {
        @Suppress("DEPRECATION")
        audio.abandonAudioFocus(null)
      }
      done()
    }
    timeout = Runnable { finish() }
    handler.postDelayed(timeout, TIMEOUT_MS)

    player = runCatching { MediaPlayer.create(context, sound, attributes, audio.generateAudioSessionId()) }.getOrNull()
    val started = player?.run {
      setOnCompletionListener { finish() }
      setOnErrorListener { _, _, _ ->
        finish()
        true
      }
      runCatching { start() }.isSuccess
    } ?: false
    if (!started) finish()
  }
}
