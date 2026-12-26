import { cleanSpeech, joinSubtitles, type Segment } from './segments';

export const MAX_SUBTITLE_BYTES = 5 * 1024 * 1024;

export type SubtitleFile = {
  segments: Segment[];
  /** False for a plain text. Its segments then only have numbers for times. */
  timed: boolean;
};

/** From 0x80 on. Hebrew subtitles are often saved like this, and Hermes only decodes UTF-8. */
const WINDOWS_1255 =
  '€\u0081‚ƒ„…†‡ˆ‰\u008a‹\u008c\u008d\u008e\u008f\u0090‘’“”•–—˜™\u009a›\u009c\u009d\u009e\u009f' +
  '\u00a0¡¢£₪¥¦§¨©×«¬\u00ad®¯°±²³´µ¶·¸¹÷»¼½¾¿' +
  '\u05b0\u05b1\u05b2\u05b3\u05b4\u05b5\u05b6\u05b7\u05b8\u05b9\u05ba\u05bb\u05bc\u05bd\u05be\u05bf\u05c0\u05c1\u05c2\u05c3' +
  '\u05f0\u05f1\u05f2\u05f3\u05f4\ufffd\ufffd\ufffd\ufffd\ufffd\ufffd\ufffd' +
  'אבגדהוזחטיךכלםמןנסעףפץצקרשת\ufffd\ufffd\u200e\u200f\ufffd';

const CHUNK = 8192;

function mapBytes(length: number, toCode: (index: number) => number): string {
  let text = '';
  for (let at = 0; at < length; at += CHUNK) {
    const size = Math.min(CHUNK, length - at);
    text += String.fromCharCode(...Array.from({ length: size }, (_, index) => toCode(at + index)));
  }
  return text;
}

/** The text of a file in UTF-8, UTF-16 or Windows-1255. Null when it is no text. */
export function decodeSubtitles(bytes: Uint8Array): string | null {
  let text: string;
  const littleEndian = bytes[0] === 0xff && bytes[1] === 0xfe;
  if (littleEndian || (bytes[0] === 0xfe && bytes[1] === 0xff)) {
    const [low, high] = littleEndian ? [0, 1] : [1, 0];
    text = mapBytes(Math.floor(bytes.length / 2), (i) => bytes[i * 2 + low] | (bytes[i * 2 + high] << 8));
  } else {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      text = mapBytes(bytes.length, (i) => (bytes[i] < 0x80 ? bytes[i] : WINDOWS_1255.charCodeAt(bytes[i] - 0x80)));
    }
  }
  return text.includes('\0') ? null : text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

const TIME = '(?:(\\d+):)?(\\d{1,2}):(\\d{2})(?:[.,](\\d{1,3}))?';
const FROM_TO = new RegExp(`^\\s*${TIME}\\s*-->\\s*${TIME}`);
/** A line of a transcript, as YouTube shows it: `1:05`, with or without the words behind it. */
const STAMP = new RegExp(`^\\s*[[(]?${TIME}[\\])]?(?:\\s+(.*))?$`);

const toMs = ([hours = '0', minutes, seconds, fraction = '']: (string | undefined)[]) =>
  (Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)) * 1000 + Number(fraction.padEnd(3, '0'));

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ', lrm: '', rlm: '' };

const withoutMarkup = (line: string) =>
  line
    .replace(/<[^>]*>|\{\\[^}]*\}/g, '')
    .replace(/&(#39|\w+);/g, (whole, name: string) => ENTITIES[name] ?? whole);

type Cue = { start: number; end: number; lines: string[] };

/** SRT and WebVTT. */
function parseCues(text: string): Segment[] {
  const isVtt = text.startsWith('WEBVTT');
  // The automatic subtitles of YouTube in WebVTT show every line again below the next one.
  const rolling = isVtt && /<\d\d:\d\d:\d\d\.\d{3}>/.test(text);
  const cues: Cue[] = [];
  let open = false;
  for (const line of text.split('\n')) {
    const times = FROM_TO.exec(line);
    if (times) {
      // The number of a subtitle stands before its times.
      const last = cues.at(-1)?.lines;
      if (last && /^\s*\d+\s*$/.test(last.at(-1) ?? '')) last.pop();
      cues.push({ start: toMs(times.slice(1, 5)), end: toMs(times.slice(5, 9)), lines: [] });
      open = true;
    } else if (line.trim() === '') {
      // WebVTT has notes between subtitles. SRT has none, but sometimes an empty line in the text.
      if (isVtt && (cues.at(-1)?.lines.length ?? 0) > 0) open = false;
    } else if (open) {
      cues.at(-1)?.lines.push(line);
    }
  }
  let shown = '';
  return cues
    .map(({ start, end, lines }) => {
      let own = lines.map((line) => withoutMarkup(line).trim()).filter(Boolean);
      if (rolling) {
        if (own[0] === shown) own = own.slice(1);
        shown = own.at(-1) ?? shown;
      }
      return { start, end, text: own.join(' ') };
    })
    .sort((a, b) => a.start - b.start);
}

/** How long the last line of a transcript counts, since nothing says when it ends. */
const LAST = 5000;

function parseStamps(lines: string[]): Segment[] | null {
  const cues: Cue[] = [];
  for (const line of lines) {
    const stamp = STAMP.exec(line);
    if (stamp) cues.push({ start: toMs(stamp.slice(1, 5)), end: 0, lines: stamp[5] ? [stamp[5]] : [] });
    else if (cues.length === 0) return null; // It begins with something else.
    else cues[cues.length - 1].lines.push(line);
  }
  if (cues.length < 2) return null;
  return cues.map(({ start, lines: own }, index) => ({
    start,
    end: Math.max(start + 1, cues[index + 1]?.start ?? start + LAST),
    text: own.join(' '),
  }));
}

/** Reads SRT, WebVTT, a copied transcript, or plain text. Null when there are no words in it. */
export function parseSubtitleFile(text: string): SubtitleFile | null {
  // A web page, data, or a format that this does not know.
  if (/^\s*(?:[<{]|\[Script Info\])/i.test(text)) return null;
  const lines = text.split('\n').filter((line) => line.trim() !== '');
  const timed = /^WEBVTT/.test(text) || lines.some((line) => FROM_TO.test(line)) ? parseCues(text) : parseStamps(lines);
  const segments = timed
    ? joinSubtitles(timed)
    : lines.flatMap((line) => cleanSpeech(line) ?? []).map((line, index) => ({ start: index, end: index + 1, text: line }));
  return segments.length > 0 ? { segments, timed: timed !== null } : null;
}
