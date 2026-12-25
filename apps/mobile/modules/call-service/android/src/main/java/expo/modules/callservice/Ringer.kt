package expo.modules.callservice

import android.app.NotificationManager
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.Ringtone
import android.media.RingtoneManager
import android.media.ToneGenerator
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator

/** Rings while the app is open, where a notification would cover the call screen. */
object Ringer {
  val VIBRATION = longArrayOf(0, 700, 500, 700, 1_100)

  private var ringtone: Ringtone? = null
  private var vibrator: Vibrator? = null
  private var tone: ToneGenerator? = null

  @Synchronized
  fun start(context: Context) {
    if (ringtone != null || vibrator != null || PhoneCall.isOnOrRinging(context)) return
    val audio = context.getSystemService(AudioManager::class.java)
    val filter = context.getSystemService(NotificationManager::class.java).currentInterruptionFilter
    val isDisturbable = filter == NotificationManager.INTERRUPTION_FILTER_ALL || filter == NotificationManager.INTERRUPTION_FILTER_UNKNOWN
    if (!isDisturbable || audio.ringerMode == AudioManager.RINGER_MODE_SILENT) return

    val attributes = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
      .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
      .build()
    if (audio.ringerMode == AudioManager.RINGER_MODE_NORMAL) {
      ringtone = runCatching {
        RingtoneManager.getRingtone(context, RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE))?.apply {
          audioAttributes = attributes
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) isLooping = true
          play()
        }
      }.getOrNull()
    }
    @Suppress("DEPRECATION")
    vibrator = (context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator)?.takeIf { it.hasVibrator() }?.apply {
      runCatching {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          vibrate(VibrationEffect.createWaveform(VIBRATION, 0), attributes)
        } else {
          vibrate(VIBRATION, 0, attributes)
        }
      }
    }
  }

  @Synchronized
  fun stop() {
    runCatching { ringtone?.stop() }
    runCatching { vibrator?.cancel() }
    ringtone = null
    vibrator = null
  }

  /** What the caller hears until someone answers. */
  @Synchronized
  fun setRingback(on: Boolean) {
    if (on == (tone != null)) return
    if (on) {
      tone = runCatching { ToneGenerator(AudioManager.STREAM_VOICE_CALL, 60).apply { startTone(ToneGenerator.TONE_SUP_RINGTONE) } }.getOrNull()
    } else {
      runCatching { tone?.stopTone() }
      runCatching { tone?.release() }
      tone = null
    }
  }
}
