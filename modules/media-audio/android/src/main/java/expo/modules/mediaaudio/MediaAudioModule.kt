package expo.modules.mediaaudio

import android.media.MediaMetadataRetriever
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.IOException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

private const val PROGRESS_EVENT = "onDecodeProgress"

/** Finds out what is in a video or audio file, and decodes its sound for the speech model. */
class MediaAudioModule : Module() {
  private val lock = Mutex()
  @Volatile private var cancelled = false

  override fun definition() = ModuleDefinition {
    Name("MediaAudio")
    Events(PROGRESS_EVENT)

    AsyncFunction("probe") Coroutine { path: String -> withContext(Dispatchers.IO) { probe(path) } }

    // 16 kHz mono samples of 16 bits, without a header. Returns the length in milliseconds, or null
    // when cancelled. The caller removes the target in every case.
    AsyncFunction("decode") Coroutine { path: String, target: String ->
      cancelled = false
      withContext(Dispatchers.IO) {
        lock.withLock {
          try {
            AudioDecoder({ cancelled }) { sendEvent(PROGRESS_EVENT, mapOf("progress" to it)) }
              .decode(File(path), File(target))
          } catch (error: IOException) {
            throw CodedException("ERR_NO_SPACE", "The decoded sound could not be written", error)
          }
        }
      }
    }

    Function("cancelDecoding") { cancelled = true }

    OnDestroy { cancelled = true }
  }

  private fun probe(path: String): Map<String, Any> {
    val retriever = MediaMetadataRetriever()
    try {
      retriever.setDataSource(path)
      fun has(key: Int) = retriever.extractMetadata(key) == "yes"
      return mapOf(
        "durationMs" to
          (retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toDoubleOrNull() ?: 0.0),
        "hasAudio" to has(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO),
        "hasVideo" to has(MediaMetadataRetriever.METADATA_KEY_HAS_VIDEO)
      )
    } catch (error: Exception) {
      throw CodedException("ERR_MEDIA", "The file is not a video or audio file", error)
    } finally {
      retriever.release()
    }
  }
}
