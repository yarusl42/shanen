package expo.modules.appsupport

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val VOLUME_EVENT = "onVolumeKey"

/** What the app needs from Android: the speech key, volume keys, and other apps. */
class AppSupportModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AppSupport")
    Events(VOLUME_EVENT)

    // Empty when the app was built without one.
    Function("getSpeechKey") { BuildConfig.SPEECH_KEY }

    // While on, the volume keys turn pages and leave the volume alone.
    Function("captureVolumeKeys") { on: Boolean ->
      VolumeKeys.listener = if (on) { up -> sendEvent(VOLUME_EVENT, mapOf("up" to up)) } else null
    }

    // Shows a file or link in another app. False when no app can, or the file is gone.
    Function("openElsewhere") { address: String ->
      val uri = Uri.parse(address)
      val intent = Intent(Intent.ACTION_VIEW).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      try {
        if (uri.scheme == "content") {
          context.contentResolver.openAssetFileDescriptor(uri, "r")?.close() ?: return@Function false
          intent
            .setDataAndType(uri, context.contentResolver.getType(uri) ?: "video/*")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        } else {
          intent.setData(uri)
        }
        context.startActivity(intent)
        true
      } catch (error: ActivityNotFoundException) {
        false
      } catch (error: SecurityException) {
        false
      } catch (error: java.io.IOException) {
        false
      } catch (error: IllegalArgumentException) {
        false
      }
    }

    OnActivityEntersBackground { VolumeKeys.listener?.let { VolumeKeys.paused = true } }
    OnActivityEntersForeground { VolumeKeys.paused = false }
    OnDestroy { VolumeKeys.listener = null }
  }

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
}
