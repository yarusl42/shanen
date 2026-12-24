package expo.modules.hebrewphonetics

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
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
import java.nio.FloatBuffer
import java.nio.LongBuffer
import java.security.MessageDigest
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

private const val PROGRESS_EVENT = "onDownloadProgress"
/** The loaded model takes about 500 MB, so it is released soon after the last use. */
private const val IDLE_MS = 30_000L
private const val SPARE_BYTES = 50L * 1024 * 1024

/** Downloads the Phonikud model and runs it. Text processing is in src/features/phonetics. */
class HebrewPhoneticsModule : Module() {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
  private val sessionLock = Mutex()
  private var session: OrtSession? = null
  private var release: Job? = null

  private val downloadLock = Mutex()
  @Volatile private var cancelled = false

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  /** Not part of Android backups: it can be downloaded again. */
  private val directory: File
    get() = File(context.noBackupFilesDir, "phonetics")

  private fun modelFile(sha256: String) = File(directory, "$sha256.onnx")

  override fun definition() = ModuleDefinition {
    Name("HebrewPhonetics")
    Events(PROGRESS_EVENT)

    AsyncFunction("isModelDownloaded") Coroutine { sha256: String ->
      withContext(Dispatchers.IO) { modelFile(sha256).exists() }
    }

    // Resumes an interrupted download. Resolves to false when cancelled.
    AsyncFunction("downloadModel") Coroutine { url: String, sha256: String, bytes: Double ->
      cancelled = false
      withContext(Dispatchers.IO) { downloadLock.withLock { download(url, sha256, bytes.toLong()) } }
    }

    Function("cancelDownload") { cancelled = true }

    AsyncFunction("deleteModel") Coroutine { ->
      sessionLock.withLock { closeSession() }
      withContext(Dispatchers.IO) { downloadLock.withLock { directory.deleteRecursively() } }
    }

    AsyncFunction("analyze") Coroutine { sha256: String, ids: List<Int> ->
      withContext(Dispatchers.Default) {
        sessionLock.withLock {
          release?.cancel()
          try {
            run(openSession(sha256), ids)
          } finally {
            release = scope.launch {
              delay(IDLE_MS)
              sessionLock.withLock { closeSession() }
            }
          }
        }
      }
    }

    OnDestroy {
      cancelled = true
      scope.cancel()
      if (sessionLock.tryLock()) {
        try {
          closeSession()
        } finally {
          sessionLock.unlock()
        }
      }
    }
  }

  private fun openSession(sha256: String): OrtSession {
    session?.let { return it }
    val file = modelFile(sha256)
    if (!file.exists()) throw CodedException("ERR_MODEL_MISSING", "The model is not downloaded", null)
    return OrtSession.SessionOptions().use { options ->
      options.setIntraOpNumThreads(Runtime.getRuntime().availableProcessors().coerceIn(1, 4))
      OrtEnvironment.getEnvironment().createSession(file.path, options)
    }.also { session = it }
  }

  private fun closeSession() {
    session?.close()
    session = null
  }

  private fun run(session: OrtSession, ids: List<Int>): Map<String, IntArray> {
    val environment = OrtEnvironment.getEnvironment()
    val size = ids.size
    val shape = longArrayOf(1, size.toLong())
    fun tensor(value: (Int) -> Long) =
      OnnxTensor.createTensor(environment, LongBuffer.wrap(LongArray(size, value)), shape)

    tensor { ids[it].toLong() }.use { input ->
      tensor { 1 }.use { mask ->
        tensor { 0 }.use { types ->
          val inputs = mapOf("input_ids" to input, "attention_mask" to mask, "token_type_ids" to types)
          session.run(inputs).use { result ->
            fun logits(name: String): FloatBuffer = (result.get(name).get() as OnnxTensor).floatBuffer
            val additional = logits("additional_logits")
            return mapOf(
              "niqqud" to argMax(logits("nikud_logits"), size),
              "shin" to argMax(logits("shin_logits"), size),
              "marks" to IntArray(size) { token ->
                (0 until 3).sumOf { bit -> if (additional.get(token * 3 + bit) > 0) 1 shl bit else 0 }
              }
            )
          }
        }
      }
    }
  }

  private fun argMax(logits: FloatBuffer, size: Int): IntArray {
    val classes = logits.remaining() / size
    return IntArray(size) { token ->
      (0 until classes).maxBy { logits.get(token * classes + it) }
    }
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
