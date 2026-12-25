package expo.modules.pdftext

import android.content.Context
import android.net.ConnectivityManager
import expo.modules.kotlin.exception.CodedException
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

private const val SPARE_BYTES = 50L * 1024 * 1024

/** The files Tesseract needs to recognize a language. */
class LanguageFiles(private val context: Context) {
  @Volatile private var cancelled = false

  /** Not part of Android backups: they can be downloaded again. */
  val root: File
    get() = File(context.noBackupFilesDir, "recognition")
  private val directory: File
    get() = File(root, "tessdata")

  private fun file(language: String): File {
    require(language.matches(Regex("[a-z]{3}")))
    return File(directory, "$language.traineddata")
  }

  fun has(language: String) = file(language).exists()

  fun delete() = root.deleteRecursively()

  fun cancel() {
    cancelled = true
  }

  /** Returns false when cancelled. A file only gets its final name after its hash was checked. */
  fun download(language: String, url: String, sha256: String, onBytes: (Long) -> Unit): Boolean {
    cancelled = false
    val target = file(language)
    if (target.exists()) return true
    directory.mkdirs()
    val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val network = manager.activeNetwork
      ?: throw CodedException("ERR_OFFLINE", "There is no network connection", null)
    val partial = File(directory, "$language.part")
    val connection = network.openConnection(URL(url)) as HttpURLConnection
    try {
      connection.connectTimeout = 20_000
      connection.readTimeout = 30_000
      connection.setRequestProperty("Accept-Encoding", "identity")
      val status = connection.responseCode
      if (status != HttpURLConnection.HTTP_OK) {
        throw CodedException("ERR_DOWNLOAD", "The server answered $status", null)
      }
      if (directory.usableSpace < connection.contentLengthLong + SPARE_BYTES) {
        throw CodedException("ERR_NO_SPACE", "Not enough free storage", null)
      }
      val digest = MessageDigest.getInstance("SHA-256")
      partial.outputStream().use { output ->
        connection.inputStream.use { input ->
          val buffer = ByteArray(64 * 1024)
          while (true) {
            if (cancelled) return false
            val count = input.read(buffer)
            if (count < 0) break
            output.write(buffer, 0, count)
            digest.update(buffer, 0, count)
            onBytes(count.toLong())
          }
        }
      }
      if (digest.digest().joinToString("") { "%02x".format(it) } != sha256) {
        throw CodedException("ERR_MODEL_CORRUPT", "The downloaded file is not the expected one", null)
      }
      if (!partial.renameTo(target)) {
        throw CodedException("ERR_MODEL_SAVE", "Could not save the file", null)
      }
      return true
    } finally {
      connection.disconnect()
      partial.delete()
    }
  }
}
