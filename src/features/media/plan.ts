/** From one time to another, in milliseconds. */
export type Span = { start: number; end: number };

/** The model listens to 30 seconds at once. Shorter pieces take it just as long. */
const MAX_WINDOW = 28_000;
/** Pauses up to this long are part of the same speech. */
const JOIN = 300;
/** Kept around speech, since its first and last sounds are easily missed. */
const PADDING = 200;

/** Puts together speech that was found piece by piece, such as across the end of a piece. */
export function joinSpeech(spans: Span[]): Span[] {
  const joined: Span[] = [];
  for (const { start, end } of spans) {
    const last = joined.at(-1);
    if (last && start - last.end <= JOIN) last.end = Math.max(last.end, end);
    else joined.push({ start, end });
  }
  return joined;
}

/**
 * Divides speech into windows that the model can listen to at once, cutting in pauses where there
 * are any. Between windows there is only silence, or nothing.
 */
export function planWindows(speech: Span[], duration: number): Span[] {
  const windows: Span[] = [];
  for (const span of speech) {
    let start = Math.max(0, span.start - PADDING, windows.at(-1)?.end ?? 0);
    const end = Math.min(duration, span.end + PADDING);
    const last = windows.at(-1);
    if (last && end - last.start <= MAX_WINDOW) {
      last.end = end;
      continue;
    }
    // Someone who talks without a pause is cut off somewhere.
    while (end - start > MAX_WINDOW) {
      windows.push({ start, end: start + MAX_WINDOW });
      start += MAX_WINDOW;
    }
    if (end > start) windows.push({ start, end });
  }
  return windows;
}

export type Recognized = Span & { text: string };

/** Sounds the model describes instead of transcribing, such as [מוזיקה], (צחוק), *רעש* and ♪. */
const DESCRIPTION = /^\s*(?:[[(*♪].*[\])*♪]|[♪♫\s]+)\s*$/;
/** The same words this often in a row are the model repeating itself, not a person. */
const MAX_REPEATS = 2;
const MIN_LENGTH = 200;

/**
 * Turns what the model heard in a window into segments of the file. Text without any speech at its
 * time is left out: the model tends to write something even when nobody says anything.
 */
export function cleanSegments(segments: Recognized[], window: Span, speech: Span[]): Recognized[] {
  const result: Recognized[] = [];
  for (const segment of segments) {
    const text = segment.text
      .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!/[\p{L}\p{N}]/u.test(text) || DESCRIPTION.test(text)) continue;
    let start = Math.min(window.end, Math.max(window.start, window.start + segment.start));
    let end = Math.min(window.end, Math.max(start, window.start + segment.end));
    const spoken = speech.filter((span) => span.start < end && span.end > start);
    if (spoken.length === 0) continue;
    // The model often includes the pause before the first word.
    start = Math.max(start, spoken[0].start - PADDING);
    end = Math.max(Math.min(end, spoken[spoken.length - 1].end + PADDING), start + MIN_LENGTH);
    const repeats = result.slice(-MAX_REPEATS);
    if (repeats.length === MAX_REPEATS && repeats.every((other) => other.text === text)) continue;
    // Two segments cannot begin together, since the start is a part of the id.
    const previous = result.at(-1);
    if (previous && start <= previous.start) start = previous.start + 1;
    result.push({ start: Math.round(start), end: Math.round(Math.max(end, start + 1)), text });
  }
  return result;
}

/** Someone speaks this long without anything being written down: worth listening again. */
const MIN_MISSED = 1500;

/** Speech in the window for which there is no text. The model sometimes skips whole sentences. */
export function findMissed(segments: Recognized[], window: Span, speech: Span[]): Span[] {
  const missed: Span[] = [];
  for (const span of speech) {
    let start = Math.max(span.start, window.start);
    const end = Math.min(span.end, window.end);
    for (const segment of segments) {
      if (segment.end <= start || segment.start >= end) continue;
      if (segment.start - start >= MIN_MISSED) missed.push({ start, end: segment.start });
      start = Math.max(start, segment.end);
    }
    if (end - start >= MIN_MISSED) missed.push({ start, end });
  }
  return missed;
}

/** Such as `1:05` or `1:02:03`. */
export function formatTime(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const two = (value: number) => String(value).padStart(2, '0');
  const minutes = Math.floor(seconds / 60);
  return minutes < 60
    ? `${minutes}:${two(seconds % 60)}`
    : `${Math.floor(minutes / 60)}:${two(minutes % 60)}:${two(seconds % 60)}`;
}

/** The last segment that has begun, as long as it is not long over. Segments are in order. */
export function segmentAt<T extends { startMs: number; endMs: number }>(segments: T[], ms: number): number {
  let low = 0;
  let high = segments.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (segments[middle].startMs <= ms) low = middle + 1;
    else high = middle;
  }
  const index = low - 1;
  return index >= 0 && ms < segments[index].endMs + 500 ? index : -1;
}
