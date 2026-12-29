package expo.modules.walktracker

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import java.io.File
import java.io.FileOutputStream
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min

/**
 * Renders a crisp 1080x1350 PNG share card for a walk (route + figures).
 * Supports both light and dark themes and optional MapLibre snapshot backdrop.
 */
object WalkShareCard {
  private const val WIDTH = 1080
  private const val HEIGHT = 1350

  fun render(context: Context, options: Map<String, Any?>): String {
    val title = (options["title"] as? String).orEmpty().ifBlank { "Walk" }
    val dateLabel = (options["dateLabel"] as? String).orEmpty()
    val distanceLabel = (options["distanceLabel"] as? String).orEmpty()
    val timeLabel = (options["timeLabel"] as? String).orEmpty()
    val paceLabel = (options["paceLabel"] as? String).orEmpty()
    val stepsLabel = (options["stepsLabel"] as? String).orEmpty()
    val caloriesLabel = (options["caloriesLabel"] as? String).orEmpty()
    val dark = options["dark"] as? Boolean ?: false
    val accentHex = (options["accentColor"] as? String) ?: if (dark) "#FFFFFF" else "#111111"
    val mapPath = options["mapSnapshotPath"] as? String
    val attribution = (options["attribution"] as? String).orEmpty()
    val showEndpoints = options["showEndpoints"] as? Boolean ?: true

    @Suppress("UNCHECKED_CAST")
    val rawPoints = (options["points"] as? List<Map<String, Any?>>).orEmpty()

    val bg = if (dark) Color.parseColor("#000000") else Color.parseColor("#FFFFFF")
    val cardBg = if (dark) Color.parseColor("#121212") else Color.parseColor("#F5F5F5")
    val ink = if (dark) Color.parseColor("#FFFFFF") else Color.parseColor("#222222")
    val ink2 = if (dark) Color.parseColor("#A1A1AA") else Color.parseColor("#717171")
    val hairline = if (dark) Color.parseColor("#262626") else Color.parseColor("#EBEBEB")
    val accent = try { Color.parseColor(accentHex) } catch (_: Exception) { ink }

    val bitmap = Bitmap.createBitmap(WIDTH, HEIGHT, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    canvas.drawColor(bg)

    val pad = 72f

    // Header: title + date
    val titlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = ink
      textSize = 54f
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    }
    val subPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = ink2
      textSize = 32f
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.NORMAL)
    }
    canvas.drawText(title.take(36), pad, 128f, titlePaint)
    canvas.drawText(dateLabel, pad, 178f, subPaint)

    // Route canvas area
    val mapRect = RectF(pad, 224f, WIDTH - pad, 860f)
    val mapBgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = cardBg }
    canvas.drawRoundRect(mapRect, 32f, 32f, mapBgPaint)

    var drewMapBitmap = false
    if (!mapPath.isNullOrBlank()) {
      val cleanPath = mapPath.removePrefix("file://")
      val bmpFile = File(cleanPath)
      if (bmpFile.exists()) {
        val snap = BitmapFactory.decodeFile(bmpFile.absolutePath)
        if (snap != null) {
          val save = canvas.save()
          val clipPath = Path().apply { addRoundRect(mapRect, 32f, 32f, Path.Direction.CW) }
          canvas.clipPath(clipPath)
          // Center-crop snapshot into mapRect
          val scale = max(mapRect.width() / snap.width, mapRect.height() / snap.height)
          val w = snap.width * scale
          val h = snap.height * scale
          val left = mapRect.centerX() - w / 2f
          val top = mapRect.centerY() - h / 2f
          canvas.drawBitmap(snap, null, RectF(left, top, left + w, top + h), Paint(Paint.FILTER_BITMAP_FLAG))
          canvas.restoreToCount(save)
          snap.recycle()
          drewMapBitmap = true
        }
      }
    }

    if (!drewMapBitmap) {
      // Subtle geometric grid
      val gridPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = hairline
        strokeWidth = 2f
      }
      val step = 72f
      var x = mapRect.left + step
      while (x < mapRect.right) {
        canvas.drawLine(x, mapRect.top, x, mapRect.bottom, gridPaint)
        x += step
      }
      var y = mapRect.top + step
      while (y < mapRect.bottom) {
        canvas.drawLine(mapRect.left, y, mapRect.right, y, gridPaint)
        y += step
      }
      drawRoute(canvas, mapRect, rawPoints, accent, ink, bg, showEndpoints)
    }

    // Border around map frame
    val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = hairline
      style = Paint.Style.STROKE
      strokeWidth = 2f
    }
    canvas.drawRoundRect(mapRect, 32f, 32f, borderPaint)

    // Attribution if map snapshot was used
    if (drewMapBitmap && attribution.isNotBlank()) {
      val attrPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = ink2
        textSize = 22f
      }
      canvas.drawText(attribution, mapRect.left + 24f, mapRect.bottom - 20f, attrPaint)
    }

    // Primary hero figure: distance
    val heroPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = ink
      textSize = 96f
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    }
    canvas.drawText(distanceLabel, pad, 988f, heroPaint)

    // Divider
    val divPaint = Paint().apply { color = hairline; strokeWidth = 2f }
    canvas.drawLine(pad, 1028f, WIDTH - pad, 1028f, divPaint)

    // 4-column secondary metrics
    val metrics = listOf(
      "Moving time" to timeLabel,
      "Avg pace" to paceLabel,
      "Steps" to stepsLabel,
      "Est. calories" to caloriesLabel,
    )
    val colW = (WIDTH - pad * 2) / 2f
    val labelPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = ink2
      textSize = 28f
    }
    val valuePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = ink
      textSize = 44f
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    }
    metrics.forEachIndexed { idx, (label, value) ->
      val col = idx % 2
      val row = idx / 2
      val x = pad + col * colW
      val yBase = 1084f + row * 108f
      canvas.drawText(label, x, yBase, labelPaint)
      canvas.drawText(value, x, yBase + 48f, valuePaint)
    }

    // Footer brand
    val footerPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = ink2
      textSize = 26f
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    }
    canvas.drawText("Progress Graph", pad, HEIGHT - 48f, footerPaint)

    val outFile = File(context.cacheDir, "walk_share_${System.currentTimeMillis()}.png")
    FileOutputStream(outFile).use { stream ->
      bitmap.compress(Bitmap.CompressFormat.PNG, 95, stream)
    }
    bitmap.recycle()
    return "file://${outFile.absolutePath}"
  }

  private fun drawRoute(
    canvas: Canvas,
    rect: RectF,
    rawPoints: List<Map<String, Any?>>,
    accent: Int,
    ink: Int,
    bg: Int,
    showEndpoints: Boolean,
  ) {
    if (rawPoints.size < 2) {
      val emptyPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#888888")
        textSize = 32f
        textAlign = Paint.Align.CENTER
      }
      canvas.drawText("Route hidden for privacy", rect.centerX(), rect.centerY() + 10f, emptyPaint)
      return
    }

    var minLat = Double.POSITIVE_INFINITY
    var maxLat = Double.NEGATIVE_INFINITY
    var minLng = Double.POSITIVE_INFINITY
    var maxLng = Double.NEGATIVE_INFINITY
    val pts = ArrayList<Triple<Double, Double, Int>>(rawPoints.size)
    for (m in rawPoints) {
      val lat = (m["lat"] as? Number)?.toDouble() ?: continue
      val lng = (m["lng"] as? Number)?.toDouble() ?: continue
      val seg = (m["segment"] as? Number)?.toInt() ?: 0
      pts.add(Triple(lat, lng, seg))
      if (lat < minLat) minLat = lat
      if (lat > maxLat) maxLat = lat
      if (lng < minLng) minLng = lng
      if (lng > maxLng) maxLng = lng
    }
    if (pts.size < 2) return

    val midLatRad = Math.toRadians((minLat + maxLat) / 2.0)
    val cosLat = max(0.1, cos(midLatRad))
    val spanX = max(1e-5, (maxLng - minLng) * cosLat)
    val spanY = max(1e-5, maxLat - minLat)

    val inset = 72f
    val drawW = rect.width() - inset * 2
    val drawH = rect.height() - inset * 2
    val scale = min(drawW / spanX.toFloat(), drawH / spanY.toFloat())
    val offsetX = rect.left + inset + (drawW - spanX.toFloat() * scale) / 2f
    val offsetY = rect.top + inset + (drawH - spanY.toFloat() * scale) / 2f

    fun toX(lng: Double) = offsetX + ((lng - minLng) * cosLat).toFloat() * scale
    fun toY(lat: Double) = offsetY + ((maxLat - lat)).toFloat() * scale

    val linePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = accent
      style = Paint.Style.STROKE
      strokeWidth = 10f
      strokeCap = Paint.Cap.ROUND
      strokeJoin = Paint.Join.ROUND
    }

    val path = Path()
    // Dashes where the walk was paused, so the route stays in one piece.
    val breaks = Path()
    for ((i, pt) in pts.withIndex()) {
      val x = toX(pt.second)
      val y = toY(pt.first)
      val prev = pts.getOrNull(i - 1)
      if (prev != null && prev.third == pt.third) {
        path.lineTo(x, y)
        continue
      }
      if (prev != null) {
        breaks.moveTo(toX(prev.second), toY(prev.first))
        breaks.lineTo(x, y)
      }
      path.moveTo(x, y)
    }
    val breakPaint = Paint(linePaint).apply {
      strokeWidth = 6f
      alpha = 150
      pathEffect = DashPathEffect(floatArrayOf(4f, 18f), 0f)
    }
    canvas.drawPath(breaks, breakPaint)
    canvas.drawPath(path, linePaint)

    // Only draw start & end markers on an untrimmed route; cut ends must not look like start/finish.
    if (!showEndpoints) return
    val start = pts.first()
    val end = pts.last()
    val ringPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = bg; style = Paint.Style.FILL }
    val startPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.parseColor("#2E7D32"); style = Paint.Style.FILL }
    val endPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = ink; style = Paint.Style.FILL }

    canvas.drawCircle(toX(start.second), toY(start.first), 16f, ringPaint)
    canvas.drawCircle(toX(start.second), toY(start.first), 11f, startPaint)
    canvas.drawCircle(toX(end.second), toY(end.first), 16f, ringPaint)
    canvas.drawCircle(toX(end.second), toY(end.first), 11f, endPaint)
  }
}
