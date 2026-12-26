package expo.modules.mediaaudio

import android.content.Context
import android.media.MediaMetadataRetriever
import android.net.Uri
import expo.modules.kotlin.exception.CodedException
import java.io.FileNotFoundException

/**
 * Where a video or audio is: a path of this app, a `content://` file of another app, or an
 * `https://` address. It is only ever read, piece by piece, and never copied.
 */
class MediaSource(private val context: Context, private val address: String) {
  private val scheme = Uri.parse(address).scheme
  private val isRemote = scheme == "https"

  fun open(retriever: MediaMetadataRetriever) = when {
    isRemote -> retriever.setDataSource(address, emptyMap())
    scheme == "content" -> retriever.setDataSource(context, Uri.parse(address))
    else -> retriever.setDataSource(address)
  }

  /** Tells a file that is gone from one that is not a video. */
  fun problem(error: Exception): CodedException {
    if (error is SecurityException || error is FileNotFoundException) {
      return CodedException("ERR_GONE", "The file is not there, or may not be read any more", error)
    }
    return if (isRemote) CodedException("ERR_UNREACHABLE", "The address cannot be read", error)
    else CodedException("ERR_MEDIA", "The file is not a video or audio file", error)
  }
}
