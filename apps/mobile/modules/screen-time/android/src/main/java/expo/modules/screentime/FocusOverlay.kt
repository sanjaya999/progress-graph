package expo.modules.screentime

import android.content.Context
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView

/**
 * The pause card drawn over a distracting app: the time left, Back to work, and Open
 * anyway once a 5-second countdown has run. Monochrome on the app's own canvas and ink
 * tones, light or dark with the system.
 */
class FocusOverlay(
  private val context: Context,
  /** Back to work, or the Back key. */
  private val onLeave: () -> Unit,
  /** Open anyway, for the app shown. */
  private val onPass: (String) -> Unit,
) {
  private val windows = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
  private val handler = Handler(Looper.getMainLooper())
  private var root: View? = null
  private var figure: TextView? = null
  /** Whether the card shown is bedtime's, whose title and button differ. */
  private var bedtime = false

  /** The app the card is shown for, or null when hidden. */
  var app: String? = null
    private set

  private data class Tones(val canvas: Int, val ink: Int, val ink2: Int, val hairline: Int)

  /** AGENTS.md's canvas, ink and hairline: white and #222222 by day, black and white by night. */
  private fun tones(): Tones {
    val night = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
    return if (night) {
      Tones(Color.BLACK, Color.WHITE, Color.parseColor("#A1A1AA"), Color.parseColor("#262626"))
    } else {
      Tones(Color.WHITE, Color.parseColor("#222222"), Color.parseColor("#717171"), Color.parseColor("#EBEBEB"))
    }
  }

  private fun dp(value: Float): Int =
    TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, context.resources.displayMetrics).toInt()

  private fun text(size: Float, color: Int, bold: Boolean = false): TextView =
    TextView(context).apply {
      setTextSize(TypedValue.COMPLEX_UNIT_SP, size)
      setTextColor(color)
      gravity = Gravity.CENTER
      if (bold) typeface = Typeface.DEFAULT_BOLD
      // Tabular figures, so the countdown does not jitter.
      fontFeatureSettings = "tnum"
    }

  private fun button(label: String, fill: Int, stroke: Int, ink: Int): TextView =
    text(15f, ink, bold = true).apply {
      text = label
      background = GradientDrawable().apply {
        cornerRadius = dp(12f).toFloat()
        setColor(fill)
        setStroke(dp(1f), stroke)
      }
      isClickable = true
      isFocusable = true
      minHeight = dp(48f)
      setPadding(dp(16f), 0, dp(16f), 0)
    }

  /** Shows the card for `app`, or only refreshes the figure when the same card already shows. */
  fun show(app: String, label: String, mode: ShieldMode, now: Long) {
    val bedtime = mode is ShieldMode.Bedtime
    if (this.app == app && this.bedtime == bedtime && root != null) {
      update(mode, now)
      return
    }
    hide()
    val tones = tones()

    val card = LinearLayout(context).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER_HORIZONTAL
      setPadding(dp(24f), dp(28f), dp(24f), dp(24f))
      background = GradientDrawable().apply {
        cornerRadius = dp(16f).toFloat()
        setColor(tones.canvas)
        setStroke(dp(1f), tones.hairline)
      }
    }
    val full = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
    card.addView(text(13f, tones.ink2).apply { text = if (bedtime) "Bedtime" else "Focus" }, full)
    val figure = text(44f, tones.ink, bold = true)
    this.figure = figure
    card.addView(figure, LinearLayout.LayoutParams(full).apply { topMargin = dp(4f) })
    card.addView(text(15f, tones.ink2).apply { text = "$label paused"; maxLines = 1 }, LinearLayout.LayoutParams(full).apply { topMargin = dp(4f) })

    val leave = button(if (bedtime) "Close app" else "Back to work", tones.ink, tones.ink, tones.canvas)
    leave.setOnClickListener { onLeave() }
    card.addView(leave, LinearLayout.LayoutParams(full).apply { topMargin = dp(28f) })

    val open = button("", tones.canvas, tones.hairline, tones.ink)
    open.setOnClickListener { onPass(app) }
    card.addView(open, LinearLayout.LayoutParams(full).apply { topMargin = dp(12f) })
    card.addView(text(12f, tones.ink2).apply { text = "2 min pass" }, LinearLayout.LayoutParams(full).apply { topMargin = dp(8f) })

    val root = object : FrameLayout(context) {
      override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.keyCode == KeyEvent.KEYCODE_BACK) {
          if (event.action == KeyEvent.ACTION_UP) onLeave()
          return true
        }
        return super.dispatchKeyEvent(event)
      }
    }.apply {
      setBackgroundColor(tones.canvas)
      isFocusableInTouchMode = true
      addView(
        card,
        FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER).apply {
          leftMargin = dp(20f)
          rightMargin = dp(20f)
        },
      )
    }

    @Suppress("DEPRECATION")
    val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
    } else {
      WindowManager.LayoutParams.TYPE_PHONE
    }
    val params = WindowManager.LayoutParams(
      WindowManager.LayoutParams.MATCH_PARENT,
      WindowManager.LayoutParams.MATCH_PARENT,
      type,
      WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
      PixelFormat.OPAQUE,
    )
    try {
      windows.addView(root, params)
    } catch (_: Exception) {
      // Display over other apps was revoked, or the window token is gone.
      this.figure = null
      return
    }
    root.requestFocus()
    this.root = root
    this.app = app
    this.bedtime = bedtime
    update(mode, now)
    countdown(open, 5)
  }

  /** Open anyway stays off for the first seconds, so the pause is a real pause. */
  private fun countdown(open: TextView, seconds: Int) {
    if (root == null) return
    open.isEnabled = seconds <= 0
    open.alpha = if (seconds <= 0) 1f else 0.4f
    open.text = if (seconds <= 0) "Open anyway" else "Open anyway · ${seconds}s"
    if (seconds > 0) handler.postDelayed({ countdown(open, seconds - 1) }, 1_000)
  }

  /** The time left: "18m left" or "1h 12m left", rounded up so it never reads 0m early. */
  fun update(mode: ShieldMode, now: Long) {
    val end = when (mode) {
      is ShieldMode.Focus -> mode.end
      is ShieldMode.Bedtime -> mode.end
      ShieldMode.Off -> return
    }
    val minutes = maxOf(1L, (end - now + 59_999) / 60_000)
    val hours = minutes / 60
    val value = if (hours > 0) "${hours}h ${minutes % 60}m left" else "${minutes}m left"
    figure?.let { if (it.text.toString() != value) it.text = value }
  }

  fun hide() {
    handler.removeCallbacksAndMessages(null)
    root?.let { runCatching { windows.removeView(it) } }
    root = null
    figure = null
    app = null
  }
}
