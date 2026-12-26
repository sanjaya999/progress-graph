package expo.modules.documentshare

import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Process
import android.provider.OpenableColumns
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.concurrent.ConcurrentLinkedQueue

class DocumentShareModule : Module() {
  private val pending = ConcurrentLinkedQueue<String>()

  @Suppress("DEPRECATION")
  @Synchronized
  private fun receive(intent: Intent?) {
    if (intent == null || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
    if (intent.action != Intent.ACTION_SEND && intent.action != Intent.ACTION_SEND_MULTIPLE) return
    val streams = runCatching {
      val extras = if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
        intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty()
      } else listOfNotNull(intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))
      val clip = intent.clipData
      val files = extras.ifEmpty {
        if (clip == null) emptyList() else (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri }
      }
      files.distinct().map { it.toString() }
    }.getOrDefault(emptyList())
    intent.action = null
    pending.addAll(streams.ifEmpty { listOf("") })
  }

  override fun definition() = ModuleDefinition {
    Name("DocumentShare")
    Events("onShare")
    OnNewIntent { intent ->
      receive(intent)
      if (pending.isNotEmpty()) sendEvent("onShare", emptyMap<String, Any>())
    }
    Function("take") {
      receive(appContext.currentActivity?.intent)
      pending.poll()
    }
    AsyncFunction("copy") { source: String, limit: Int ->
      val context = requireNotNull(appContext.reactContext)
      val resolver = context.contentResolver
      val uri = Uri.parse(source)
      require(uri.scheme == "content")
      // Only read files explicitly granted to this app, never via ambient storage access.
      require(context.checkUriPermission(uri, Process.myPid(), Process.myUid(),
        Intent.FLAG_GRANT_READ_URI_PERMISSION) == PackageManager.PERMISSION_GRANTED)
      val provider = context.packageManager.resolveContentProvider(requireNotNull(uri.authority), 0)
      require(provider?.applicationInfo?.uid != context.applicationInfo.uid)
      val name = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
        if (it.moveToFirst()) it.getString(0) else null
      }
      val file = File.createTempFile("incoming-", ".tmp", context.cacheDir)
      try {
        requireNotNull(resolver.openInputStream(uri)).use { input ->
          file.outputStream().use { output ->
            val buffer = ByteArray(65536)
            var total = 0
            while (true) {
              val count = input.read(buffer)
              if (count < 0) break
              total += count
              if (total > limit) break
              output.write(buffer, 0, count)
            }
            if (total > limit) {
              file.delete()
              return@AsyncFunction mapOf("size" to total)
            }
          }
        }
        mapOf("uri" to Uri.fromFile(file).toString(), "size" to file.length(),
          "name" to name, "mime" to resolver.getType(uri))
      } catch (error: Exception) {
        file.delete()
        throw error
      }
    }
  }
}
