import type { ReaderBlock, ReaderDocument, ReaderPage } from '@/db/schema';

import { countLetters } from './tokens';

export type DocumentFormat = ReaderDocument['format'];
export type Direction = ReaderBlock['direction'];
export type StyleRange = ReaderBlock['styles'][number];

/** A block as the reader shows it, whatever file it comes from. */
export type Block = Omit<ReaderBlock, 'documentId'>;

/** What an importer finds. Ids, order and direction are filled in by finishBlocks(). */
export type RawBlock = Pick<Block, 'kind' | 'text'> &
  Partial<Pick<Block, 'level' | 'marker' | 'direction' | 'styles' | 'asset' | 'source'>>;

/** What every importer returns. Nothing is saved yet. */
export type ImportedDocument = {
  format: DocumentFormat;
  title: string;
  blocks: Block[];
  warnings: string[];
  /** Files to store next to the original, by name. */
  assets: Map<string, Uint8Array>;
  /** Only for PDF files. */
  pages: Pick<ReaderPage, 'page' | 'status'>[];
};

/** A problem with a file. The message is shown to the user. */
export class ReaderImportError extends Error {}

export class ImportCancelled extends Error {
  constructor() {
    super('The import was cancelled');
  }
}

export function throwIfCancelled(signal?: AbortSignal) {
  if (signal?.aborted) throw new ImportCancelled();
}

/** Gives the screen a chance to update, and the user to cancel, during long work. */
export async function pause(signal?: AbortSignal) {
  await new Promise((resolve) => setTimeout(resolve, 0));
  throwIfCancelled(signal);
}

/** Longer texts are split, so that the reader never has to show a huge block at once. */
export const MAX_BLOCK_LENGTH = 3000;

export function directionOf(text: string, fallback: Direction = 'ltr'): Direction {
  const { hebrew, latin } = countLetters(text);
  if (hebrew === 0 && latin === 0) return fallback;
  return hebrew >= latin ? 'rtl' : 'ltr';
}

/** Where to cut a long text: after a sentence if possible, else between words. */
function splitPoint(text: string, from: number): number {
  const limit = from + MAX_BLOCK_LENGTH;
  if (text.length <= limit) return text.length;
  const part = text.slice(from, limit);
  const sentence = Math.max(...['. ', '! ', '? ', '.\n', '\n'].map((end) => part.lastIndexOf(end)));
  if (sentence > MAX_BLOCK_LENGTH / 2) return from + sentence + 1;
  const space = part.lastIndexOf(' ');
  if (space > MAX_BLOCK_LENGTH / 2) return from + space + 1;
  // Never between the halves of a character or a letter and its vowel points.
  let end = limit;
  while (end > from + 1 && /[\uDC00-\uDFFF\u0591-\u05C7\u0300-\u036F]/.test(text[end])) end--;
  return end;
}

/**
 * Numbers the blocks of one chapter or page. The ids depend only on the place in the file, so
 * importing the same file again gives the same ones.
 */
export function finishBlocks(
  section: number,
  raw: RawBlock[],
  { prefix = `s${section}`, fallback = 'ltr' as Direction } = {}
): Block[] {
  const blocks: Block[] = [];
  for (const block of raw) {
    const { text } = block;
    const direction = block.direction ?? directionOf(text, fallback);
    for (let start = 0; start === 0 || start < text.length; ) {
      const end = splitPoint(text, start);
      const styles = (block.styles ?? [])
        .filter((range) => range.start < end && range.end > start)
        .map((range) => ({
          ...range,
          start: Math.max(range.start, start) - start,
          end: Math.min(range.end, end) - start,
        }));
      blocks.push({
        id: `${prefix}b${blocks.length + 1}`,
        section,
        position: blocks.length + 1,
        kind: block.kind,
        level: block.level ?? null,
        marker: start === 0 ? (block.marker ?? null) : null,
        text: text.slice(start, end),
        direction,
        styles,
        asset: block.asset ?? null,
        source: block.source ?? null,
      });
      if (end <= start) break;
      start = end;
    }
  }
  return blocks;
}

/** A title made from a file name such as `my_book.txt`. */
export function titleFromFileName(name: string): string {
  return cleanTitle(name.replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/_+/g, ' '));
}

export const cleanTitle = (title: string) => title.replace(/\s+/g, ' ').trim().slice(0, 200);
