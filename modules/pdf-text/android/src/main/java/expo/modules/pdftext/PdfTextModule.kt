package expo.modules.pdftext

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import com.googlecode.tesseract.android.TessBaseAPI
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import io.legere.pdfiumandroid.PdfDocument
import io.legere.pdfiumandroid.PdfPage
import io.legere.pdfiumandroid.PdfPasswordException
import io.legere.pdfiumandroid.PdfiumCore
import java.io.File
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

private const val PROGRESS_EVENT = "onDownloadProgress"

/** Wide enough to tell text and pictures from an empty page. */
private const val OVERVIEW_WIDTH = 240

/** Scans gain nothing beyond this resolution, and a page then takes at most 36 MB. */
private const val RECOGNITION_DPI = 300f
private const val MAX_PIXELS = 9_000_000f

/**
 * Reads the characters of PDF pages and where they are, with PDFium, and recognizes the text of
 * scanned pages with Tesseract. Putting the characters in reading order is done in TypeScript.
 */
class PdfTextModule : Module() {
  /** Neither library may be used by two threads at once, and one page at a time limits memory. */
  private val lock = Mutex()
  private val downloadLock = Mutex()
  private var open: Pair<String, PdfDocument>? = null
  private var recognizer: Pair<String, TessBaseAPI>? = null

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private val languageFiles by lazy { LanguageFiles(context) }

  override fun definition() = ModuleDefinition {
    Name("PdfText")
    Events(PROGRESS_EVENT)

    // The address of a chosen file often has only a number in place of its name.
    AsyncFunction("getFileName") Coroutine { address: String ->
      withContext(Dispatchers.IO) {
        runCatching {
          context.contentResolver
            .query(Uri.parse(address), arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
            ?.use { if (it.moveToFirst()) it.getString(0) else null }
        }.getOrNull()
      }
    }

    AsyncFunction("getPageCount") Coroutine { path: String ->
      locked { document(path).getPageCount() }
    }

    // JSON, see PageContent in src/features/reader/pdf/native.ts.
    AsyncFunction("readPage") Coroutine { path: String, index: Int ->
      locked { document(path).openPage(index).use(::readPage) }
    }

    AsyncFunction("renderPage") Coroutine { path: String, index: Int, width: Int, target: String ->
      locked {
        val bitmap = document(path).openPage(index).use { page ->
          render(page, width.toFloat() / page.getPageWidthPoint())
        }
        try {
          File(target).outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 80, it) }
        } finally {
          bitmap.recycle()
        }
        Unit
      }
    }

    AsyncFunction("closeDocument") Coroutine { -> locked { close() } }

    // JSON, see RecognizedPage in src/features/reader/pdf/native.ts.
    AsyncFunction("recognizePage") Coroutine { path: String, index: Int, languages: String ->
      locked { document(path).openPage(index).use { recognize(it, languages) } }
    }

    // Makes a running recognizePage return early with what it has.
    Function("stopRecognition") { recognizer?.second?.stop() }

    AsyncFunction("releaseRecognizer") Coroutine { -> locked { releaseRecognizer() } }

    AsyncFunction("hasLanguage") Coroutine { language: String ->
      withContext(Dispatchers.IO) { languageFiles.has(language) }
    }

    // Resolves to false when cancelled.
    AsyncFunction("downloadLanguage") Coroutine { language: String, url: String, sha256: String ->
      withContext(Dispatchers.IO) {
        downloadLock.withLock {
          languageFiles.download(language, url, sha256) { bytes ->
            sendEvent(PROGRESS_EVENT, mapOf("bytes" to bytes.toDouble()))
          }
        }
      }
    }

    Function("cancelDownload") { languageFiles.cancel() }

    AsyncFunction("deleteLanguages") Coroutine { ->
      locked {
        releaseRecognizer()
        languageFiles.delete()
      }
    }

    OnDestroy {
      languageFiles.cancel()
      recognizer?.second?.stop()
    }
  }

  private suspend fun <T> locked(work: () -> T): T =
    withContext(Dispatchers.IO) { lock.withLock { work() } }

  private fun close() {
    open?.second?.close()
    open = null
  }

  private fun document(path: String): PdfDocument {
    open?.let { (name, document) -> if (name == path) return document }
    close()
    val document = try {
      PdfiumCore(context).newDocument(
        ParcelFileDescriptor.open(File(path), ParcelFileDescriptor.MODE_READ_ONLY)
      )
    } catch (error: PdfPasswordException) {
      throw CodedException("ERR_PASSWORD", "The document is protected by a password", error)
    } catch (error: Exception) {
      throw CodedException("ERR_PDF", "The document cannot be opened", error)
    }
    open = path to document
    return document
  }

  private fun render(page: PdfPage, scale: Float): Bitmap {
    val width = max(1, (page.getPageWidthPoint() * scale).roundToInt())
    val height = max(1, (page.getPageHeightPoint() * scale).roundToInt())
    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    bitmap.eraseColor(Color.WHITE)
    page.renderPageBitmap(bitmap, 0, 0, width, height, renderAnnot = true)
    return bitmap
  }

  private fun readPage(page: PdfPage): String {
    val codes = StringBuilder()
    val boxes = JSONArray()
    val sizes = JSONArray()
    page.openTextPage().use { text ->
      for (index in 0 until max(0, text.textPageCountChars())) {
        val box = text.textPageGetCharBox(index) ?: continue
        codes.append(text.textPageGetUnicode(index))
        // Tenths of a point, to keep the result small.
        for (value in floatArrayOf(box.left, box.bottom, box.right, box.top)) {
          boxes.put((value * 10).roundToInt())
        }
        sizes.put((text.getFontSize(index) * 10).roundToInt())
      }
    }
    return JSONObject()
      .put("width", page.getPageWidthPoint())
      .put("height", page.getPageHeightPoint())
      .put("rotation", page.getPageRotation())
      .put("text", codes.toString())
      .put("boxes", boxes)
      .put("sizes", sizes)
      .put("ink", overview(page))
      .toString()
  }

  /**
   * A small picture of the page as one string per row, with `#` where there is something dark. It
   * shows whether there is more on the page than its characters.
   */
  private fun overview(page: PdfPage): JSONArray {
    val bitmap = render(page, OVERVIEW_WIDTH.toFloat() / max(1, page.getPageWidthPoint()))
    val rows = JSONArray()
    try {
      val row = IntArray(bitmap.width)
      for (y in 0 until min(bitmap.height, OVERVIEW_WIDTH * 4)) {
        bitmap.getPixels(row, 0, bitmap.width, 0, y, bitmap.width, 1)
        rows.put(String(CharArray(row.size) { x ->
          val color = row[x]
          val brightness = (Color.red(color) * 3 + Color.green(color) * 6 + Color.blue(color)) / 10
          if (brightness < 160) '#' else ' '
        }))
      }
    } finally {
      bitmap.recycle()
    }
    return rows
  }

  private fun releaseRecognizer() {
    recognizer?.second?.recycle()
    recognizer = null
  }

  private fun recognizer(languages: String): TessBaseAPI {
    recognizer?.let { (name, api) -> if (name == languages) return api }
    releaseRecognizer()
    if (languages.split('+').any { !languageFiles.has(it) }) {
      throw CodedException("ERR_MODEL_MISSING", "The language files are not downloaded", null)
    }
    val api = TessBaseAPI()
    if (!api.init(languageFiles.root.path, languages, TessBaseAPI.OEM_LSTM_ONLY)) {
      api.recycle()
      throw CodedException("ERR_RECOGNIZER", "The language files cannot be loaded", null)
    }
    api.pageSegMode = TessBaseAPI.PageSegMode.PSM_AUTO
    recognizer = languages to api
    return api
  }

  private fun recognize(page: PdfPage, languages: String): String {
    val api = recognizer(languages)
    val area = page.getPageWidthPoint().toFloat() * page.getPageHeightPoint()
    val scale = min(RECOGNITION_DPI / 72f, sqrt(MAX_PIXELS / max(1f, area)))
    val bitmap = render(page, scale)
    val words = JSONArray()
    try {
      api.setImage(bitmap)
      api.getUTF8Text()
      val iterator = api.resultIterator
      if (iterator != null) {
        val word = TessBaseAPI.PageIteratorLevel.RIL_WORD
        iterator.begin()
        do {
          val text = iterator.getUTF8Text(word)
          if (text.isNullOrBlank()) continue
          val box = iterator.getBoundingRect(word)
          words.put(
            JSONObject()
              .put("text", text)
              .put("confidence", iterator.confidence(word).roundToInt())
              .put("box", JSONArray(listOf(box.left, box.top, box.right, box.bottom)))
              .put("line", iterator.isAtBeginningOf(TessBaseAPI.PageIteratorLevel.RIL_TEXTLINE))
              .put("paragraph", iterator.isAtBeginningOf(TessBaseAPI.PageIteratorLevel.RIL_PARA))
          )
        } while (iterator.next(word))
        iterator.delete()
      }
      return JSONObject()
        .put("width", bitmap.width)
        .put("height", bitmap.height)
        .put("words", words)
        .toString()
    } finally {
      api.clear()
      bitmap.recycle()
    }
  }
}
