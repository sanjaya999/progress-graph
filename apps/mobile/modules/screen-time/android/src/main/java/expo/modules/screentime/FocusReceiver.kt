package expo.modules.screentime

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * The notification's End button, the alarm at each session end and bedtime edge, and
 * boot, update and clock changes, which clear or shift alarms. All but End only reconcile.
 */
class FocusReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == FocusShield.ACTION_END) FocusShield.end(context) else FocusShield.reconcile(context)
  }
}
