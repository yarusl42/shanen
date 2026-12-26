import {
  cleanTitle,
  finishBlocks,
  pause,
  ReaderImportError,
  titleFromFileName,
  type ImportedDocument,
  type RawBlock,
} from './model';
import { countLetters } from './tokens';

export const MAX_TXT_BYTES = 10 * 1024 * 1024;

type Line = { start: number; end: number };

const isBlank = (line: string) => line.trim() === '';

/**
 * Whether the lines were broken at a fixed width, as in many plain text books. Then a line break
 * inside a paragraph means nothing.
 */
function isHardWrapped(paragraphs: string[][]): boolean {
  // The last line of a paragraph is shorter, so it says nothing.
  const inner = paragraphs.flatMap((lines) => lines.slice(0, -1)).map((line) => line.length);
  if (inner.length < 3) return false;
  const sorted = [...inner].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const longest = sorted[Math.floor(sorted.length * 0.98)];
  return median >= 45 && longest <= 120 && median >= longest * 0.7;
}

/** Splits the text into paragraphs. The words are not changed. */
export function splitParagraphs(text: string): RawBlock[] {
  const lines: Line[] = [];
  for (let start = 0; start <= text.length; ) {
    const newline = text.indexOf('\n', start);
    const end = newline < 0 ? text.length : newline;
    lines.push({ start, end });
    start = end + 1;
  }
  const textOf = ({ start, end }: Line) => text.slice(start, end);

  const groups: Line[][] = [];
  let group: Line[] = [];
  for (const line of lines) {
    if (!isBlank(textOf(line))) group.push(line);
    else if (group.length > 0) {
      groups.push(group);
      group = [];
    }
  }
  if (group.length > 0) groups.push(group);

  const wrapped = isHardWrapped(groups.map((group) => group.map(textOf)));
  const blankLines = groups.length > 1;
  const width = Math.max(0, ...groups.flat().map((line) => line.end - line.start));

  return groups.flatMap((group): RawBlock[] => {
    // Without blank lines every line is a paragraph of its own.
    const parts = wrapped || blankLines ? [group] : group.map((line) => [line]);
    return parts.map((part) => {
      const start = part[0].start;
      const end = part[part.length - 1].end;
      const prose =
        wrapped && part.slice(0, -1).every((line) => line.end - line.start >= Math.min(width, 80) * 0.55);
      const content = text.slice(start, end);
      return {
        kind: 'paragraph',
        text: (prose ? content.replace(/\n/g, ' ') : content).trim(),
        source: `${start}-${end}`,
      };
    });
  });
}

/** The text of a file, with one kind of line break. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes.length > MAX_TXT_BYTES) {
    throw new ReaderImportError(`This file is larger than ${MAX_TXT_BYTES / 1024 / 1024} MB.`);
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new ReaderImportError(
      'This file is not UTF-8 text. Save it again with the UTF-8 encoding and retry.'
    );
  }
  if (text.includes('\0')) throw new ReaderImportError('This file is not a text file.');
  return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

export async function importTxt(
  bytes: Uint8Array,
  fileName: string,
  signal?: AbortSignal
): Promise<ImportedDocument> {
  const text = decodeText(bytes);
  await pause(signal);
  const raw = splitParagraphs(text);
  if (raw.length === 0) throw new ReaderImportError('This file has no text.');
  await pause(signal);

  const { hebrew, latin } = countLetters(text);
  return {
    format: 'txt',
    title: titleFromFileName(fileName) || cleanTitle(raw[0].text).slice(0, 60),
    blocks: finishBlocks(1, raw, { fallback: hebrew > latin ? 'rtl' : 'ltr' }),
    warnings: [],
    assets: new Map(),
    pages: [],
  };
}
