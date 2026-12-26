package expo.modules.keyboardmedia

import android.content.Context
import android.graphics.BitmapFactory
import android.net.Uri
import android.view.View
import android.view.inputmethod.InputMethodManager
import androidx.core.view.ContentInfoCompat
import androidx.core.view.ViewCompat
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import kotlin.concurrent.thread

private const val MAX_BYTES = 30_000_000L

/** Lets a text field take GIFs, stickers and pictures from the keyboard or the clipboard. */
class KeyboardMediaModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("KeyboardMedia")
    Events("onPicture")
    AsyncFunction("accept") { tag: Int -> accept(tag) }.runOnQueue(Queues.MAIN)
  }

  private fun accept(tag: Int) {
    val field = appContext.findView<View>(tag) ?: return
    if (ViewCompat.getOnReceiveContentMimeTypes(field) != null) return
    ViewCompat.setOnReceiveContentListener(field, arrayOf("image/*")) { view, content -> receive(tag, view.context.applicationContext, content) }
    // The keyboard is told what a field takes when it opens, which was a moment ago.
    field.context.getSystemService(InputMethodManager::class.java)?.restartInput(field)
  }

  /** Returns what the field should handle itself, such as pasted text. */
  private fun receive(tag: Int, context: Context, content: ContentInfoCompat): ContentInfoCompat? {
    if (!content.clip.description.hasMimeType("image/*")) return content
    val parts = content.partition { item -> item.uri != null }
    val pictures = parts.first ?: return content
    // One address, so it belongs to a picture only when there is just one.
    val link = content.linkUri?.toString()?.takeIf { pictures.clip.itemCount == 1 }
    // Access to the files lasts as long as `pictures`.
    thread {
      for (index in 0 until pictures.clip.itemCount) {
        val picture = runCatching { copy(context, pictures.clip.getItemAt(index).uri) }.getOrNull()
        sendEvent("onPicture", mapOf("tag" to tag, "picture" to picture, "link" to link))
      }
    }
    return parts.second
  }

  private fun copy(context: Context, uri: Uri): Map<String, Any> {
    require(uri.scheme == "content")
    // Another app must not have this one read its own files.
    val owner = context.packageManager.resolveContentProvider(requireNotNull(uri.authority), 0)
    require(owner?.applicationInfo?.uid != context.applicationInfo.uid)
    val folder = File(context.cacheDir, "Keyboard").apply { mkdirs() }
    val file = File.createTempFile("picture-", null, folder)
    try {
      requireNotNull(context.contentResolver.openInputStream(uri)).use { input ->
        file.outputStream().use { output ->
          val buffer = ByteArray(65536)
          var total = 0L
          while (true) {
            val count = input.read(buffer)
            if (count < 0) break
            total += count
            require(total <= MAX_BYTES)
            output.write(buffer, 0, count)
          }
        }
      }
      val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeFile(file.path, size)
      require(size.outWidth > 0 && size.outHeight > 0)
      return mapOf(
        "uri" to Uri.fromFile(file).toString(),
        "mime" to requireNotNull(size.outMimeType),
        "width" to size.outWidth,
        "height" to size.outHeight,
      )
    } catch (error: Exception) {
      file.delete()
      throw error
    }
  }
}
