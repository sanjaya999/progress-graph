package expo.modules.callservice

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import org.json.JSONObject
import java.util.UUID

/** A call that rings on this phone. */
data class RingingCall(
  val callId: String,
  val conversationId: String,
  val title: String,
  val video: Boolean,
  /** Epoch ms when it gives up. */
  val until: Long,
  /** Only the buttons of this app's own notification carry it, so no other app can answer a call. */
  val token: String = UUID.randomUUID().toString(),
) {
  fun toMap(): Map<String, Any?> = mapOf(
    "callId" to callId,
    "conversationId" to conversationId,
    "title" to title,
    "video" to video,
  )

  fun toJson(): String = JSONObject(toMap() + mapOf("until" to until, "token" to token)).toString()

  companion object {
    fun fromJson(json: String): RingingCall? = runCatching {
      JSONObject(json).run {
        RingingCall(getString("callId"), getString("conversationId"), getString("title"), getBoolean("video"), getLong("until"), getString("token"))
      }
    }.getOrNull()
  }
}

/**
 * The ringing notification. The system plays the channel's ringtone, so silent mode, Do Not Disturb
 * and the person's own channel settings all count. It survives this process.
 */
object IncomingCall {
  const val ACTION_ANSWER = "expo.modules.callservice.ANSWER"
  const val ACTION_SHOW = "expo.modules.callservice.SHOW"
  const val EXTRA_CALL = "callId"
  const val EXTRA_CONVERSATION = "conversationId"
  const val EXTRA_TOKEN = "callToken"

  private const val CHANNEL = "calls"
  private const val NOTIFICATION_ID = 7401
  private const val PREFS = "expo.modules.callservice"
  private const val KEY_RINGING = "ringing"

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  /** The call ringing now, kept on disk because the process may die while it rings. */
  fun current(context: Context): RingingCall? =
    prefs(context).getString(KEY_RINGING, null)?.let(RingingCall::fromJson)?.takeIf { it.until > System.currentTimeMillis() }

  /** Must run before JS makes its channels: a channel keeps the sound it was created with. */
  fun createChannel(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val channel = NotificationChannel(CHANNEL, "Calls", NotificationManager.IMPORTANCE_HIGH).apply {
      description = "Incoming calls"
      setSound(
        RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build(),
      )
      enableVibration(true)
      vibrationPattern = Ringer.VIBRATION
    }
    context.getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
  }

  /** Remembers the call without a notification, for when the app itself shows it. */
  fun remember(context: Context, call: RingingCall): RingingCall {
    // The same call keeps its token, or the buttons already on screen would stop working.
    val kept = current(context)?.takeIf { it.callId == call.callId } ?: call
    prefs(context).edit().putString(KEY_RINGING, kept.toJson()).commit()
    return kept
  }

  fun show(context: Context, call: RingingCall) {
    val ringing = remember(context, call)
    val manager = context.getSystemService(NotificationManager::class.java)
    if (!manager.areNotificationsEnabled()) return
    createChannel(context)
    // During a phone call it neither rings nor covers the screen.
    val isQuiet = PhoneCall.isOnOrRinging(context)
    if (!isQuiet) LockScreen.allow(context)
    val open = activity(context, ACTION_SHOW, ringing)
    val decline = PendingIntent.getService(
      context,
      0,
      Intent(context, DeclineCallService::class.java)
        .putExtra(EXTRA_CALL, ringing.callId)
        .putExtra(EXTRA_CONVERSATION, ringing.conversationId),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
    val answer = activity(context, ACTION_ANSWER, ringing)
    val name = ringing.title.ifBlank { "Call" }
    // What the lock screen shows when the person hides sensitive content.
    val hidden = CallNotification.builder(context, CHANNEL)
      .setContentTitle("Incoming call")
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setContentIntent(open)
      .addAction(0, "Decline", decline)
      .addAction(0, "Answer", answer)
      .build()
    val left = (ringing.until - System.currentTimeMillis()).coerceAtLeast(1_000L)
    val notification = CallNotification.builder(context, CHANNEL)
      .setContentText(if (ringing.video) "Video call" else "Voice call")
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .setPublicVersion(hidden)
      .setContentIntent(open)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setTimeoutAfter(left)
      .apply {
        if (isQuiet) {
          // Android only allows the call style together with a full-screen intent.
          setContentTitle(name).addAction(0, "Decline", decline).addAction(0, "Answer", answer).setSilent(true)
          return@apply
        }
        val caller = Person.Builder().setName(name).setImportant(true).build()
        setStyle(NotificationCompat.CallStyle.forIncomingCall(caller, decline, answer).setIsVideo(ringing.video))
        setFullScreenIntent(open, true)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
          setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), android.media.AudioManager.STREAM_RING)
          setVibrate(Ringer.VIBRATION)
        }
      }
      .build()
      // Rings until it is answered instead of once.
      .apply { if (!isQuiet) flags = flags or Notification.FLAG_INSISTENT }
    runCatching { manager.notify(NOTIFICATION_ID, notification) }
  }

  /** Takes the notification away. The call stays known while the app shows it. */
  fun hide(context: Context) = context.getSystemService(NotificationManager::class.java).cancel(NOTIFICATION_ID)

  /** Answered, declined, cancelled or answered on another device. */
  fun stop(context: Context) {
    prefs(context).edit().remove(KEY_RINGING).commit()
    hide(context)
    Ringer.stop()
  }

  private fun activity(context: Context, action: String, call: RingingCall): PendingIntent {
    val intent = CallNotification.openApp(context, action)
      .putExtra(EXTRA_CALL, call.callId)
      .putExtra(EXTRA_TOKEN, call.token)
    return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }
}

/** What the incoming and the ongoing notification share. */
internal object CallNotification {
  fun builder(context: Context, channel: String): NotificationCompat.Builder {
    val resources = context.resources
    // expo-notifications' config plugin writes these from the app config's icon and color.
    val icon = resources.getIdentifier("notification_icon", "drawable", context.packageName)
    val color = resources.getIdentifier("notification_icon_color", "color", context.packageName)
    return NotificationCompat.Builder(context, channel)
      .setSmallIcon(if (icon != 0) icon else context.applicationInfo.icon)
      .apply { if (color != 0) setColor(context.getColor(color)) }
  }

  /** The app's own screen. The action keeps this intent apart from others to the same screen. */
  fun openApp(context: Context, action: String): Intent {
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
    return Intent(action)
      .setComponent(launch?.component)
      .setPackage(context.packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
  }
}
