package expo.modules.vaultocr

import android.content.Context
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

internal class ModelFiles(context: Context) {
  private val root = File(context.noBackupFilesDir, "gemma4-e2b")
  val model = File(root, "gemma-4-E2B-it.litertlm")
  private val partial = File(root, "download.part")
  val size = 2481831936L
  private val sha = "3bbd6af6e175fec302cf1a0ebbbf13a0dd15a446215e20abec980042d9f27415"
  private val source = "https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/c6a1202a829ddd234650c1adaebfa7215c935c8b/gemma-4-E2B-it.litertlm"

  fun installed() = model.length() == size
  fun received() = if (installed()) size else partial.length()
  fun remove() = root.deleteRecursively()

  fun download(checkActive: () -> Unit) {
    if (installed()) return
    check(root.isDirectory || root.mkdirs())
    if (partial.length() > size) check(partial.delete())
    if (root.usableSpace < size - partial.length() + 600_000_000L) error("storage")
    val buffer = ByteArray(256 * 1024)
    val offset = partial.length()
    if (offset < size) {
      val conn = URL(source).openConnection() as HttpURLConnection
      try {
        conn.connectTimeout = 15000
        conn.readTimeout = 15000
        conn.setRequestProperty("Accept-Encoding", "identity")
        if (offset > 0) conn.setRequestProperty("Range", "bytes=$offset-")
        val append = when (conn.responseCode) {
          200 -> false
          206 -> {
            check(conn.getHeaderField("Content-Range")?.startsWith("bytes $offset-") == true)
            true
          }
          else -> error("network")
        }
        conn.inputStream.use { input ->
          java.io.FileOutputStream(partial, append).use { output ->
            var written = if (append) offset else 0L
            while (true) {
              checkActive()
              val n = input.read(buffer)
              if (n < 0) break
              written += n
              check(written <= size)
              output.write(buffer, 0, n)
            }
          }
        }
      } finally { conn.disconnect() }
    }
    check(partial.length() == size)
    val digest = MessageDigest.getInstance("SHA-256")
    partial.inputStream().use { input ->
      while (true) {
        checkActive()
        val n = input.read(buffer)
        if (n < 0) break
        digest.update(buffer, 0, n)
      }
    }
    if (digest.digest().joinToString("") { "%02x".format(it) } != sha) {
      partial.delete()
      error("integrity")
    }
    checkActive()
    check(partial.renameTo(model))
  }
}
