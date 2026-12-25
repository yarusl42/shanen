package expo.modules.examplemodel

import android.content.Context
import android.net.ConnectivityManager
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

private const val PROGRESS_EVENT = "onDownloadProgress"
private const val SPARE_BYTES = 200L * 1024 * 1024

/** The language model for example sentences. llama.rn runs it. */
class ExampleModelModule : ModelFileModule("ExampleModel", "examples", "gguf")

/** The speech model for transcripts. whisper.rn runs it. */
class SpeechModelModule : ModelFileModule("SpeechModel", "transcription", "bin")

/** Downloads and stores one model. The download works like the one in modules/hebrew-phonetics. */
abstract class ModelFileModule(
  private val moduleName: String,
  private val folder: String,
  private val extension: String
) : Module() {
  private val downloadLock = Mutex()
  @Volatile private var cancelled = false

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  /** Not part of Android backups: it can be downloaded again. */
  private val directory: File
    get() = File(context.noBackupFilesDir, folder)

  private fun modelFile(sha256: String) = File(directory, "$sha256.$extension")

  override fun definition() = ModuleDefinition {
    Name(moduleName)
    Events(PROGRESS_EVENT)

    // Null when the model is not downloaded.
    AsyncFunction("getModelPath") Coroutine { sha256: String ->
      withContext(Dispatchers.IO) { modelFile(sha256).takeIf { it.exists() }?.path }
    }

    // Resumes an interrupted download. Resolves to false when cancelled.
    AsyncFunction("downloadModel") Coroutine { url: String, sha256: String, bytes: Double ->
      cancelled = false
      withContext(Dispatchers.IO) { downloadLock.withLock { download(url, sha256, bytes.toLong()) } }
    }

    Function("cancelDownload") { cancelled = true }

    AsyncFunction("deleteModel") Coroutine { ->
      withContext(Dispatchers.IO) { downloadLock.withLock { directory.deleteRecursively() } }
    }

    OnDestroy { cancelled = true }
  }

  private fun download(url: String, sha256: String, bytes: Long): Boolean {
    val target = modelFile(sha256)
    if (target.exists()) return true
    directory.mkdirs()
    val partial = File(directory, "$sha256.part")
    if (partial.length() > bytes) partial.delete()
    if (directory.usableSpace < bytes - partial.length() + SPARE_BYTES) {
      throw CodedException("ERR_NO_SPACE", "Not enough free storage", null)
    }

    if (partial.length() < bytes && !fetch(url, partial, bytes)) return false

    if (partial.length() != bytes || hash(partial) != sha256) {
      partial.delete()
      throw CodedException("ERR_MODEL_CORRUPT", "The downloaded file is not the expected model", null)
    }
    if (!partial.renameTo(target)) {
      throw CodedException("ERR_MODEL_SAVE", "Could not save the model", null)
    }
    return true
  }

  /** Appends the missing part of the file. Returns false when cancelled. */
  private fun fetch(url: String, partial: File, bytes: Long): Boolean {
    // Staying on the network that was checked keeps a Wi-Fi download off mobile data.
    val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val network = manager.activeNetwork
      ?: throw CodedException("ERR_OFFLINE", "There is no network connection", null)
    val connection = network.openConnection(URL(url)) as HttpURLConnection
    try {
      connection.connectTimeout = 20_000
      connection.readTimeout = 30_000
      connection.setRequestProperty("Accept-Encoding", "identity")
      if (partial.length() > 0) connection.setRequestProperty("Range", "bytes=${partial.length()}-")
      val resumed = when (val status = connection.responseCode) {
        HttpURLConnection.HTTP_OK -> false
        HttpURLConnection.HTTP_PARTIAL -> true
        else -> throw CodedException("ERR_DOWNLOAD", "The server answered $status", null)
      }
      var done = if (resumed) partial.length() else 0L
      var reported = -1L
      FileOutputStream(partial, resumed).use { output ->
        connection.inputStream.use { input ->
          val buffer = ByteArray(64 * 1024)
          while (true) {
            if (cancelled) return false
            val percent = done * 100 / bytes
            if (percent != reported) {
              reported = percent
              sendEvent(PROGRESS_EVENT, mapOf("progress" to done.toDouble() / bytes))
            }
            val count = input.read(buffer)
            if (count < 0) break
            output.write(buffer, 0, count)
            done += count
            if (done > bytes) break
          }
        }
      }
      return true
    } finally {
      connection.disconnect()
    }
  }

  private fun hash(file: File): String {
    val digest = MessageDigest.getInstance("SHA-256")
    file.inputStream().use { input ->
      val buffer = ByteArray(1024 * 1024)
      while (true) {
        val count = input.read(buffer)
        if (count < 0) break
        digest.update(buffer, 0, count)
      }
    }
    return digest.digest().joinToString("") { "%02x".format(it) }
  }
}
