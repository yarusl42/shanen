package expo.modules.mediaaudio

import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import expo.modules.kotlin.exception.CodedException
import java.io.File
import java.io.OutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.max
import kotlin.math.min

/** What the speech model listens to. */
const val SAMPLE_RATE = 16_000
private const val BYTES_PER_SECOND = SAMPLE_RATE * 2L
private const val SPARE_BYTES = 100L * 1024 * 1024
private const val TIMEOUT_US = 10_000L

/** A shorter gap between two pieces is only rounding in their times. */
private const val GAP_US = 60_000L

/** Decodes the sound of a video or audio file to 16 kHz mono PCM, a small piece at a time. */
class AudioDecoder(private val isCancelled: () -> Boolean, private val onProgress: (Double) -> Unit) {
  private lateinit var output: OutputStream
  private val block = ByteBuffer.allocate(64 * 1024).order(ByteOrder.LITTLE_ENDIAN)
  private var written = 0L
  private var resampler: Resampler? = null
  private var rate = 0
  private var channels = 0
  private var encoding = AudioFormat.ENCODING_PCM_16BIT
  /** Input samples since the last known time, to notice gaps. */
  private var nextTimeUs = -1L
  private var mono = FloatArray(0)

  /** Returns the length in milliseconds, or null when cancelled. */
  fun decode(source: File, target: File): Double? {
    val extractor = MediaExtractor()
    var codec: MediaCodec? = null
    try {
      try {
        extractor.setDataSource(source.path)
      } catch (error: Exception) {
        throw CodedException("ERR_MEDIA", "The file cannot be read", error)
      }
      val track = (0 until extractor.trackCount).firstOrNull {
        extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true
      } ?: throw CodedException("ERR_NO_AUDIO", "The file has no sound", null)
      if (extractor.drmInitData != null) {
        throw CodedException("ERR_PROTECTED", "The file is copy-protected", null)
      }
      val format = extractor.getTrackFormat(track)
      val durationUs = if (format.containsKey(MediaFormat.KEY_DURATION)) format.getLong(MediaFormat.KEY_DURATION) else 0L
      requireSpace(target, durationUs / 1_000_000 * BYTES_PER_SECOND)
      extractor.selectTrack(track)
      codec = try {
        MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME)!!).apply {
          configure(format, null, null, 0)
          start()
        }
      } catch (error: Exception) {
        throw CodedException("ERR_UNSUPPORTED_AUDIO", "This phone cannot decode the sound", error)
      }
      target.outputStream().use { stream ->
        output = stream
        if (!run(extractor, codec, format, durationUs, target)) return null
        flush()
      }
      return written * 1000.0 / BYTES_PER_SECOND
    } catch (error: MediaCodec.CodecException) {
      throw CodedException("ERR_UNSUPPORTED_AUDIO", "The sound cannot be decoded", error)
    } finally {
      runCatching { codec?.stop() }
      codec?.release()
      extractor.release()
    }
  }

  private fun requireSpace(target: File, bytes: Long) {
    if (target.parentFile!!.usableSpace < bytes + SPARE_BYTES) {
      throw CodedException("ERR_NO_SPACE", "Not enough free storage", null)
    }
  }

  private fun run(
    extractor: MediaExtractor,
    codec: MediaCodec,
    format: MediaFormat,
    durationUs: Long,
    target: File
  ): Boolean {
    use(format)
    val info = MediaCodec.BufferInfo()
    var inputEnded = false
    var reported = -1L
    while (true) {
      if (isCancelled()) return false
      if (!inputEnded) {
        val index = codec.dequeueInputBuffer(TIMEOUT_US)
        if (index >= 0) {
          val size = extractor.readSampleData(codec.getInputBuffer(index)!!, 0)
          if (size < 0) {
            codec.queueInputBuffer(index, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
            inputEnded = true
          } else {
            codec.queueInputBuffer(index, 0, size, extractor.sampleTime, 0)
            extractor.advance()
          }
        }
      }
      val index = codec.dequeueOutputBuffer(info, TIMEOUT_US)
      if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) use(codec.outputFormat)
      if (index < 0) continue
      if (info.size > 0) {
        val data = codec.getOutputBuffer(index)!!
        data.position(info.offset)
        data.limit(info.offset + info.size)
        add(data.order(ByteOrder.nativeOrder()), info.presentationTimeUs)
      }
      codec.releaseOutputBuffer(index, false)
      if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) {
        resampler?.finish(::write)
        return true
      }
      if (durationUs > 0) {
        val percent = info.presentationTimeUs * 100 / durationUs
        if (percent > reported) {
          reported = percent
          onProgress(min(1.0, percent / 100.0))
          // The length in the file may be wrong, so it is not enough to check once.
          requireSpace(target, 0)
        }
      }
    }
  }

  private fun use(format: MediaFormat) {
    val nextRate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
    channels = max(1, format.getInteger(MediaFormat.KEY_CHANNEL_COUNT))
    encoding = if (format.containsKey(MediaFormat.KEY_PCM_ENCODING)) {
      format.getInteger(MediaFormat.KEY_PCM_ENCODING)
    } else AudioFormat.ENCODING_PCM_16BIT
    if (nextRate == rate) return
    if (rate != 0 && written > 0) resampler?.finish(::write)
    rate = nextRate
    resampler = Resampler(rate, SAMPLE_RATE)
  }

  private fun add(data: ByteBuffer, timeUs: Long) {
    val float = encoding == AudioFormat.ENCODING_PCM_FLOAT
    if (!float && encoding != AudioFormat.ENCODING_PCM_16BIT) {
      throw CodedException("ERR_UNSUPPORTED_AUDIO", "Unknown sample format $encoding", null)
    }
    val frames = data.remaining() / (if (float) 4 else 2) / channels
    // The sound may begin later than the picture, or pause. Times must still match the video.
    val gapUs = timeUs - max(0L, nextTimeUs)
    if (gapUs > GAP_US) silence(gapUs * rate / 1_000_000)
    nextTimeUs = max(0L, timeUs) + frames * 1_000_000L / rate
    // What comes before the start is never played.
    val skipped = if (timeUs < 0) min(frames.toLong(), -timeUs * rate / 1_000_000).toInt() else 0

    if (mono.size < frames) mono = FloatArray(frames)
    for (frame in 0 until frames) {
      var sum = 0f
      for (channel in 0 until channels) sum += if (float) data.getFloat() else data.getShort() / 32768f
      if (frame >= skipped) mono[frame - skipped] = sum / channels
    }
    resampler!!.add(mono, frames - skipped, ::write)
  }

  private fun silence(samples: Long) {
    val empty = FloatArray(4096)
    var left = samples
    while (left > 0 && !isCancelled()) {
      val count = min(left, empty.size.toLong()).toInt()
      resampler!!.add(empty, count, ::write)
      left -= count
    }
  }

  private fun write(sample: Float) {
    if (block.remaining() < 2) flush()
    block.putShort((sample * 32767f).coerceIn(-32768f, 32767f).toInt().toShort())
    written += 2
  }

  private fun flush() {
    output.write(block.array(), 0, block.position())
    block.clear()
  }
}
