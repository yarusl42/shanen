package expo.modules.mediaaudio

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.net.Uri
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import kotlin.concurrent.thread
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

private const val THUMBNAIL_SIZE = 640

/** Finds out what is in a video or audio file, and takes a picture of it. */
class MediaAudioModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MediaAudio")

    AsyncFunction("probe") Coroutine { address: String -> withContext(Dispatchers.IO) { probe(address) } }

    // Saves a small picture of the video as a JPEG. False when there is none.
    AsyncFunction("saveThumbnail") Coroutine { address: String, target: String ->
      withContext(Dispatchers.IO) { saveThumbnail(address, File(target)) }
    }

    // Gives back the lasting permission to read a file that the user chose.
    Function("releaseAccess") { address: String ->
      try {
        context.contentResolver
          .releasePersistableUriPermission(Uri.parse(address), Intent.FLAG_GRANT_READ_URI_PERMISSION)
      } catch (_: SecurityException) {
        // There was none.
      }
    }

    // Earlier versions of the app could download 1.7 GB of speech models. Nothing uses them any more.
    OnCreate {
      val models = File(context.noBackupFilesDir, "transcription")
      if (models.exists()) thread { models.deleteRecursively() }
    }
  }

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private fun saveThumbnail(address: String, target: File): Boolean {
    val retriever = MediaMetadataRetriever()
    try {
      MediaSource(context, address).open(retriever)
      // Often the first picture of a video is black.
      val length = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
      val picture = retriever.embeddedPicture?.let { BitmapFactory.decodeByteArray(it, 0, it.size) }
        ?: retriever.getFrameAtTime(minOf(length / 10, 60_000L) * 1000)
        ?: return false
      val scale = minOf(1f, THUMBNAIL_SIZE / maxOf(picture.width, picture.height).toFloat())
      val small = Bitmap.createScaledBitmap(
        picture, maxOf(1, (picture.width * scale).toInt()), maxOf(1, (picture.height * scale).toInt()), true
      )
      target.outputStream().use { small.compress(Bitmap.CompressFormat.JPEG, 80, it) }
      return true
    } catch (error: Exception) {
      return false
    } finally {
      retriever.release()
    }
  }

  private fun probe(address: String): Map<String, Any> {
    val source = MediaSource(context, address)
    val retriever = MediaMetadataRetriever()
    try {
      source.open(retriever)
      fun has(key: Int) = retriever.extractMetadata(key) == "yes"
      return mapOf(
        "durationMs" to
          (retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toDoubleOrNull() ?: 0.0),
        "hasAudio" to has(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO),
        "hasVideo" to has(MediaMetadataRetriever.METADATA_KEY_HAS_VIDEO)
      )
    } catch (error: Exception) {
      throw source.problem(error)
    } finally {
      retriever.release()
    }
  }
}
