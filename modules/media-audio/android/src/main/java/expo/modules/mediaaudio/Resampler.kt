package expo.modules.mediaaudio

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.roundToInt
import kotlin.math.sin

/** Positions between two input samples that have their own filter. */
private const val PHASES = 256

/** Zero crossings of the filter on each side. */
private const val LOBES = 10

/**
 * Changes the sample rate of a stream, which may arrive in pieces of any length. A windowed sinc
 * filter removes what the new rate cannot carry, which would otherwise be heard as noise.
 */
class Resampler(from: Int, to: Int) {
  private val step = from.toDouble() / to
  private val scale = max(1.0, step)
  private val reach = (LOBES * scale).toInt() + 1
  private val filters = Array(PHASES) { phase ->
    val taps = FloatArray(reach * 2) { index ->
      val x = (index - reach + 1 - phase.toDouble() / PHASES) / scale
      val window = if (x <= -LOBES || x >= LOBES) 0.0 else 0.5 + 0.5 * cos(PI * x / LOBES)
      (if (x == 0.0) 1.0 else sin(PI * x) / (PI * x) * window).toFloat()
    }
    val sum = taps.sum()
    FloatArray(taps.size) { taps[it] / sum }
  }

  /** Input that is still needed. It starts with silence, so that output starts at once. */
  private var input = FloatArray(1 shl 16)
  private var size = reach - 1
  private var position = (reach - 1).toDouble()

  /** Calls `emit` with every sample that is ready. */
  fun add(samples: FloatArray, count: Int, emit: (Float) -> Unit) {
    if (size + count > input.size) input = input.copyOf(max(input.size * 2, size + count))
    samples.copyInto(input, size, 0, count)
    size += count
    while (true) {
      var base = floor(position).toInt()
      var phase = ((position - base) * PHASES).roundToInt()
      if (phase == PHASES) {
        phase = 0
        base++
      }
      if (base + reach >= size) break
      val filter = filters[phase]
      var sum = 0f
      val first = base - reach + 1
      for (index in filter.indices) sum += filter[index] * input[first + index]
      emit(sum)
      position += step
    }
    val used = floor(position).toInt() - reach
    if (used > 0) {
      input.copyInto(input, 0, used, size)
      size -= used
      position -= used
    }
  }

  /** The end of the stream: lets out what was waiting for later input. */
  fun finish(emit: (Float) -> Unit) = add(FloatArray(reach), reach, emit)
}
