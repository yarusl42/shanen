package expo.modules.backuparchive

import android.content.Context
import android.net.Uri
import android.system.Os
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.security.MessageDigest
import java.util.zip.CRC32
import java.util.zip.ZipEntry
import java.util.zip.ZipException
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

private const val PROGRESS_EVENT = "onArchiveProgress"
private const val MANIFEST = "manifest.json"
private const val MAX_MANIFEST = 32 * 1024 * 1024
private const val SPARE_BYTES = 200L * 1024 * 1024

class SourceFile : Record {
  /** In the archive. */
  @Field val name: String = ""
  @Field val path: String = ""
}

class ExpectedFile : Record {
  @Field val name: String = ""
  @Field val bytes: Double = 0.0
  @Field val sha256: String = ""
}

private class Cancelled : Exception()

/**
 * Writes and reads backup archives piece by piece, so their size does not matter. They are ZIP
 * files that begin with a list of their contents. What may be in them is decided in TypeScript, see
 * src/features/backup/manifest.ts.
 */
class BackupArchiveModule : Module() {
  private val lock = Mutex()
  @Volatile private var cancelled = false
  private val buffer = ByteArray(256 * 1024)

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("BackupArchive")
    Events(PROGRESS_EVENT)

    // Adds the size and checksum of every file to the manifest. Resolves to false when cancelled.
    AsyncFunction("write") Coroutine { target: String, manifest: String, files: List<SourceFile> ->
      cancellable { write(target, JSONObject(manifest), files) }
    }

    AsyncFunction("readManifest") Coroutine { source: String ->
      withContext(Dispatchers.IO) { open(source).use { readManifest(ZipInputStream(it)) } }
    }

    // Extracts exactly the expected files. Anything else in the archive, or anything different, is
    // an error. Resolves to false when cancelled. The caller removes the directory then.
    AsyncFunction("extract") Coroutine { source: String, directory: String, files: List<ExpectedFile> ->
      cancellable { extract(source, File(directory), files) }
    }

    Function("cancel") { cancelled = true }

    // Moves a file or directory at once, or not at all. An existing file is replaced.
    Function("rename") { from: String, to: String -> Os.rename(from, to) }

    OnDestroy { cancelled = true }
  }

  // Not called `run`: inside of the definition that is Kotlin's own function.
  private suspend fun cancellable(work: () -> Unit): Boolean {
    cancelled = false
    return withContext(Dispatchers.IO) {
      lock.withLock {
        try {
          work()
          true
        } catch (_: Cancelled) {
          false
        }
      }
    }
  }

  private fun open(source: String): InputStream = try {
    BufferedInputStream(
      context.contentResolver.openInputStream(Uri.parse(source)) ?: throw IOException("No stream"),
      256 * 1024
    )
  } catch (error: Exception) {
    throw CodedException("ERR_READ", "The backup cannot be opened", error)
  }

  private inner class Progress(private val total: Long) {
    private var done = 0L
    private var reported = -1L

    fun add(bytes: Int) {
      if (cancelled) throw Cancelled()
      done += bytes
      val permille = if (total > 0) done * 1000 / total else 1000
      if (permille == reported) return
      reported = permille
      sendEvent(PROGRESS_EVENT, mapOf("progress" to (permille / 1000.0).coerceAtMost(1.0)))
    }
  }

  private inline fun InputStream.forEachPiece(use: (Int) -> Unit) {
    while (true) {
      val count = read(buffer)
      if (count < 0) break
      use(count)
    }
  }

  private fun MessageDigest.hex() = digest().joinToString("") { "%02x".format(it) }

  private class Known(val bytes: Long, val crc: Long, val sha256: String)

  private fun write(target: String, manifest: JSONObject, files: List<SourceFile>) {
    // Every file is read twice: the list with the checksums comes first in the archive.
    val progress = Progress(files.sumOf { File(it.path).length() } * 2)
    val known = files.map { file ->
      val digest = MessageDigest.getInstance("SHA-256")
      val crc = CRC32()
      var bytes = 0L
      File(file.path).inputStream().use { input ->
        input.forEachPiece { count ->
          digest.update(buffer, 0, count)
          crc.update(buffer, 0, count)
          bytes += count
          progress.add(count)
        }
      }
      Known(bytes, crc.value, digest.hex())
    }
    val list = JSONArray()
    files.zip(known).forEach { (file, content) ->
      list.put(JSONObject().put("name", file.name).put("bytes", content.bytes).put("sha256", content.sha256))
    }
    manifest.put("files", list)

    val output: OutputStream = try {
      context.contentResolver.openOutputStream(Uri.parse(target), "wt") ?: throw IOException("No stream")
    } catch (error: Exception) {
      throw CodedException("ERR_WRITE", "The backup cannot be written there", error)
    }
    try {
      ZipOutputStream(output.buffered(256 * 1024)).use { zip ->
        zip.putNextEntry(ZipEntry(MANIFEST))
        zip.write(manifest.toString().toByteArray())
        zip.closeEntry()
        files.zip(known).forEach { (file, content) ->
          val entry = ZipEntry(file.name)
          // Pictures, sound and video do not get any smaller.
          if (!file.name.endsWith(".db")) {
            entry.method = ZipEntry.STORED
            entry.size = content.bytes
            entry.compressedSize = content.bytes
            entry.crc = content.crc
          }
          zip.putNextEntry(entry)
          File(file.path).inputStream().use { input ->
            input.forEachPiece { count ->
              zip.write(buffer, 0, count)
              progress.add(count)
            }
          }
          zip.closeEntry()
        }
      }
    } catch (error: ZipException) {
      throw CodedException("ERR_CHANGED", "A file changed while it was backed up", error)
    } catch (error: IOException) {
      throw CodedException("ERR_WRITE", "The backup could not be written completely", error)
    }
  }

  private fun readManifest(zip: ZipInputStream): String {
    val entry = try {
      zip.nextEntry
    } catch (error: IOException) {
      throw CodedException("ERR_DAMAGED", "The backup is damaged", error)
    }
    if (entry?.name != MANIFEST) throw CodedException("ERR_NOT_BACKUP", "This is not a backup", null)
    val content = ByteArrayOutputStream()
    try {
      zip.forEachPiece { count ->
        content.write(buffer, 0, count)
        if (content.size() > MAX_MANIFEST) {
          throw CodedException("ERR_NOT_BACKUP", "The list of contents is too long", null)
        }
      }
    } catch (error: IOException) {
      throw CodedException("ERR_DAMAGED", "The backup is damaged", error)
    }
    return content.toString("UTF-8")
  }

  private fun extract(source: String, directory: File, files: List<ExpectedFile>) {
    directory.mkdirs()
    val total = files.sumOf { it.bytes.toLong() }
    if (directory.usableSpace < total + SPARE_BYTES) {
      throw CodedException("ERR_NO_SPACE", "Not enough free storage", null)
    }
    val root = directory.canonicalPath + File.separator
    val progress = Progress(total)
    val missing = files.associateBy { it.name }.toMutableMap()
    fun damaged(reason: String, cause: Throwable? = null) = CodedException("ERR_DAMAGED", reason, cause)
    try {
      ZipInputStream(open(source)).use { zip ->
        readManifest(zip)
        while (true) {
          val entry = zip.nextEntry ?: break
          val expected = missing.remove(entry.name) ?: throw damaged("Unexpected: ${entry.name.take(100)}")
          val target = File(directory, expected.name)
          if (!target.canonicalPath.startsWith(root)) throw damaged("Outside of the backup")
          target.parentFile!!.mkdirs()
          val digest = MessageDigest.getInstance("SHA-256")
          var left = expected.bytes.toLong()
          target.outputStream().use { output ->
            zip.forEachPiece { count ->
              left -= count
              // Before writing it, so that an archive cannot fill the storage.
              if (left < 0) throw damaged("Longer than expected")
              output.write(buffer, 0, count)
              digest.update(buffer, 0, count)
              progress.add(count)
            }
            output.fd.sync()
          }
          if (left != 0L || digest.hex() != expected.sha256) throw damaged("Different from its checksum")
        }
      }
    } catch (error: ZipException) {
      throw damaged("Not readable", error)
    } catch (error: java.io.EOFException) {
      throw damaged("Cut off", error)
    } catch (error: IOException) {
      throw CodedException("ERR_WRITE", "The backup could not be copied", error)
    }
    if (missing.isNotEmpty()) throw damaged("${missing.size} files are missing")
  }
}
