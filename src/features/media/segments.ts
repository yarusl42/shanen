/** A part of a text and when it is said, in milliseconds. */
export type Segment = { start: number; end: number; text: string };

/** Sounds that are described instead of said, such as [מוזיקה], (צחוק), *רעש* and ♪. */
const DESCRIPTION = /^\s*(?:[[(*♪].*[\])*♪]|[♪♫\s]+)\s*$/;

/** The text without marks of direction and line breaks. Null when nobody says it. */
export function cleanSpeech(raw: string): string | null {
  const text = raw
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return /[\p{L}\p{N}]/u.test(text) && !DESCRIPTION.test(text) ? text : null;
}

const PAUSE = 2000;
const LONG = 220;
const SENTENCE_END = /[.!?…]["'”״)\]]*$/;

/** Subtitles are cut to fit a screen. Puts them together again, up to the end of a sentence. */
export function joinSubtitles(subtitles: Segment[]): Segment[] {
  const result: Segment[] = [];
  let open = false;
  for (const subtitle of subtitles) {
    const text = cleanSpeech(subtitle.text);
    if (text === null) continue;
    const start = Math.max(0, Math.round(subtitle.start));
    const end = Math.max(start + 1, Math.round(subtitle.end));
    const last = result.at(-1);
    if (last && open && start - last.end < PAUSE && last.text.length + text.length < LONG) {
      last.text += ` ${text}`;
      last.end = Math.max(last.end, end);
    } else {
      // The start is a part of the id, so no two can begin together.
      result.push({ start: Math.max(start, (last?.start ?? -1) + 1), end, text });
    }
    open = !SENTENCE_END.test(text);
  }
  return result.map((segment) => ({ ...segment, end: Math.max(segment.end, segment.start + 1) }));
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
