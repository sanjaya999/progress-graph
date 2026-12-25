package expo.modules.callservice

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.graphics.Color
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import java.lang.ref.WeakReference

/**
 * Lets the call screen, and only that, show over the lock screen. The rest of the app stays behind
 * it: a black cover hides whatever was open until the call screen has drawn, and leaving the call
 * screen gives the lock screen back.
 */
object LockScreen {
  /** The slowest start of the app on an old phone. */
  private const val COVER_MS = 20_000L

  private val handler = Handler(Looper.getMainLooper())
  private var activity = WeakReference<Activity>(null)
  private var cover = WeakReference<View>(null)
  private var isCallScreen = false

  fun attach(next: Activity) {
    activity = WeakReference(next)
  }

  fun detach(old: Activity) {
    if (activity.get() === old) {
      activity.clear()
      cover.clear()
      isCallScreen = false
    }
  }

  private fun isLocked(target: Activity) = target.getSystemService(KeyguardManager::class.java).isKeyguardLocked

  /** A call rings. The cover goes up first, so nothing private shows for even one frame. */
  fun allow(context: Context) {
    val target = activity.get() ?: return
    val left = (IncomingCall.current(context)?.until ?: return) - System.currentTimeMillis()
    target.runOnUiThread {
      if (isLocked(target)) addCover(target)
      set(target, true)
    }
    // JS sleeps in the background, so it cannot be the one to take this back when nobody answers.
    handler.postDelayed({ releaseIfOver(context) }, left + 1_000)
  }

  /** The screen is being made. It has nothing to cover yet. */
  fun allowNew(context: Context, target: Activity) {
    if (IncomingCall.current(context) != null) set(target, true)
  }

  fun coverNew(context: Context, target: Activity) {
    if (IncomingCall.current(context) != null && isLocked(target)) addCover(target)
  }

  /** No call rings and none is on screen: nothing may show over the lock screen. */
  fun releaseIfOver(context: Context) {
    if (!isCallScreen && cover.get() == null && IncomingCall.current(context) == null) release()
  }

  /** The call screen has drawn. */
  fun uncover() {
    isCallScreen = true
    val target = activity.get() ?: return
    target.runOnUiThread { removeCover() }
  }

  /** The call screen is gone. While locked, Android covers the app again. */
  fun release() {
    isCallScreen = false
    val target = activity.get() ?: return
    target.runOnUiThread {
      set(target, false)
      // Behind the lock screen again before the cover goes.
      target.window.decorView.postDelayed({ removeCover() }, 300)
    }
  }

  private fun set(target: Activity, on: Boolean) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      target.setShowWhenLocked(on)
      target.setTurnScreenOn(on)
    } else {
      @Suppress("DEPRECATION")
      val flags = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
      if (on) target.window.addFlags(flags) else target.window.clearFlags(flags)
    }
  }

  private fun addCover(target: Activity) {
    if (cover.get()?.parent != null) return
    val view = View(target).apply {
      setBackgroundColor(Color.BLACK)
      isClickable = true
    }
    cover = WeakReference(view)
    // The call was over before the app could show it.
    handler.postDelayed({ if (cover.get() === view) release() }, COVER_MS)
    (target.window.decorView as ViewGroup).addView(view, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
  }

  private fun removeCover() {
    val view = cover.get() ?: return
    (view.parent as? ViewGroup)?.removeView(view)
    cover.clear()
  }
}
