package expo.modules.mlkittranslation

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import com.google.android.gms.tasks.Task
import com.google.mlkit.common.model.DownloadConditions
import com.google.mlkit.common.model.RemoteModelManager
import com.google.mlkit.nl.translate.TranslateLanguage
import com.google.mlkit.nl.translate.TranslateRemoteModel
import com.google.mlkit.nl.translate.Translation
import com.google.mlkit.nl.translate.TranslatorOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Hebrew-English translation on the device. The English model is part of ML Kit itself. */
class MlKitTranslationModule : Module() {
  private val hebrewModel = TranslateRemoteModel.Builder(TranslateLanguage.HEBREW).build()

  private val modelManager
    get() = RemoteModelManager.getInstance()

  override fun definition() = ModuleDefinition {
    Name("MlKitTranslation")

    AsyncFunction("isModelDownloaded") { promise: Promise ->
      modelManager.isModelDownloaded(hebrewModel).settle(promise, "ERR_MODEL_STATUS") { it }
    }

    // ML Kit waits, possibly forever, until the conditions are met. Callers check
    // getConnection() first.
    AsyncFunction("downloadModel") { wifiOnly: Boolean, promise: Promise ->
      val conditions = DownloadConditions.Builder()
        .apply { if (wifiOnly) requireWifi() }
        .build()
      modelManager.download(hebrewModel, conditions).settle(promise, "ERR_MODEL_DOWNLOAD") { null }
    }

    AsyncFunction("translate") { text: String, source: String, target: String, promise: Promise ->
      val options = TranslatorOptions.Builder()
        .setSourceLanguage(source)
        .setTargetLanguage(target)
        .build()
      val translator = Translation.getClient(options)
      translator.translate(text)
        .addOnCompleteListener { translator.close() }
        .settle(promise, "ERR_TRANSLATE") { it }
    }

    /** Returns "none", "wifi" or "other". */
    Function("getConnection") {
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
      val capabilities = manager.getNetworkCapabilities(manager.activeNetwork)
      when {
        capabilities == null ||
          !capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) -> "none"
        capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
        else -> "other"
      }
    }
  }

  private fun <T> Task<T>.settle(promise: Promise, code: String, convert: (T) -> Any?) {
    addOnSuccessListener { promise.resolve(convert(it)) }
    addOnFailureListener { promise.reject(code, it.message, it) }
  }
}
