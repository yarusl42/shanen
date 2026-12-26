import type { Block } from './model';
import type { BlockOutline, Mark } from './repository';
import { hasHebrew, isVocalized, sentenceAround, tokenize, type Token } from './tokens';

/** A piece of a block for the page: text, the number of its word if any, its style, and whether it is saved. */
export type Piece = { t: string; w?: number; b?: 1; i?: 1; s?: 1 };

export type PageBlock = {
  id: string;
  kind: Block['kind'];
  level: number | null;
  marker: string | null;
  dir: Block['direction'];
  pieces: Piece[];
  /** A picture as a data URI. */
  image?: string;
};

/** Blocks that are loaded and removed together. */
export type Chunk = { ids: string[]; length: number };

const CHUNK_LENGTH = 3000;
const CHUNK_BLOCKS = 25;

export function toChunks(outline: BlockOutline[]): Chunk[] {
  const chunks: Chunk[] = [];
  for (const { id, length } of outline) {
    const last = chunks.at(-1);
    if (last && last.length + length <= CHUNK_LENGTH && last.ids.length < CHUNK_BLOCKS) {
      last.ids.push(id);
      last.length += length;
    } else chunks.push({ ids: [id], length });
  }
  return chunks;
}

/** Only on exactly the word it was made for. */
const markFor = (token: Token, marks: Map<number, Mark>) => {
  const mark = marks.get(token.index);
  return mark?.original === token.text ? mark : undefined;
};

export function marksByBlock(marks: Mark[]): Map<string, Map<number, Mark>> {
  const result = new Map<string, Map<number, Mark>>();
  for (const mark of marks) {
    const block = result.get(mark.blockId) ?? new Map<number, Mark>();
    block.set(mark.token, mark);
    result.set(mark.blockId, block);
  }
  return result;
}

const NO_MARKS: Map<number, Mark> = new Map();

/** Splits a block into words and what is between them, with added niqqud and styles. */
export function toPageBlock(block: Block, marks = NO_MARKS, image?: string, saved: number[] = []): PageBlock {
  const { text, styles } = block;
  const pieces: Piece[] = [];
  const styleAt = (position: number) => {
    const has = (style: 'bold' | 'italic') =>
      styles.some((range) => range.style === style && range.start <= position && position < range.end);
    return { ...(has('bold') && { b: 1 as const }), ...(has('italic') && { i: 1 as const }) };
  };
  const edges = [...new Set(styles.flatMap(({ start, end }) => [start, end]))].sort((a, b) => a - b);
  const isSaved = new Set(saved);
  const wordOf = (word: number) => ({ w: word, ...(isSaved.has(word) && { s: 1 as const }) });
  const add = (start: number, end: number, word?: number) => {
    const cuts = [start, ...edges.filter((edge) => edge > start && edge < end), end];
    for (let index = 0; index + 1 < cuts.length; index++) {
      const t = text.slice(cuts[index], cuts[index + 1]);
      if (t) pieces.push({ t, ...(word !== undefined && wordOf(word)), ...styleAt(cuts[index]) });
    }
  };
  let position = 0;
  for (const token of tokenize(text)) {
    add(position, token.start);
    const mark = markFor(token, marks);
    if (mark) pieces.push({ t: mark.value, ...wordOf(token.index), ...styleAt(token.start) });
    else add(token.start, token.end, token.index);
    position = token.end;
  }
  add(position, text.length);
  const { id, kind, level, marker, direction } = block;
  return { id, kind, level, marker, dir: direction, pieces, ...(image && { image }) };
}

/** A place in the text: the word with this number in this block. */
export type Place = { block: string; word: number };
/** From one word to another, both included, in reading order. */
export type Selection = { start: Place; end: Place };

/** One block of a selection, with the selected words. */
export type SelectedPart = { block: Block; tokens: Token[] };

/** Null when the places do not exist in these blocks, which must be in reading order. */
export function resolveSelection(blocks: Block[], { start, end }: Selection): SelectedPart[] | null {
  const from = blocks.findIndex(({ id }) => id === start.block);
  const to = blocks.findIndex(({ id }) => id === end.block);
  if (from < 0 || to < from) return null;
  const parts = blocks.slice(from, to + 1).map((block, index, { length }): SelectedPart => {
    const tokens = tokenize(block.text);
    if (index === 0 && !tokens[start.word]) return { block, tokens: [] };
    const first = index === 0 ? start.word : 0;
    const last = index === length - 1 ? end.word : tokens.length - 1;
    return { block, tokens: tokens.slice(first, last + 1) };
  });
  const last = parts[parts.length - 1];
  if (parts[0].tokens.length === 0 || last.tokens.at(-1)?.index !== end.word) return null;
  return parts.filter(({ tokens }) => tokens.length > 0);
}

/** The selected text, including what is between the words. With marks, as it is displayed. */
export function selectedText(parts: SelectedPart[], marks?: Map<string, Map<number, Mark>>): string {
  return parts
    .map(({ block, tokens }) => {
      let text = '';
      let position = tokens[0].start;
      for (const token of tokens) {
        const mark = marks && markFor(token, marks.get(block.id) ?? NO_MARKS);
        text += block.text.slice(position, token.start) + (mark?.value ?? token.text);
        position = token.end;
      }
      return text;
    })
    .join('\n');
}

/** The sentences around a selection. Null when it spans blocks, where there is no one sentence. */
export function surroundingSentence(parts: SelectedPart[]): string | null {
  if (parts.length !== 1) return null;
  const { block, tokens } = parts[0];
  const { start, end } = sentenceAround(block.text, tokens[0].start, tokens[tokens.length - 1].end);
  return block.text.slice(start, end).replace(/\s+/g, ' ').trim();
}

export type NiqqudState = {
  /** Selected Hebrew words that are not vocalized in the file. */
  targets: { part: SelectedPart; token: Token; marked: boolean }[];
  /** There is Hebrew in the selection. Without it niqqud makes no sense. */
  possible: boolean;
  /** Every word that can have added niqqud has it, so the button removes it. */
  active: boolean;
};

export function niqqudState(parts: SelectedPart[], marks: Map<string, Map<number, Mark>>): NiqqudState {
  const targets = parts.flatMap((part) =>
    part.tokens
      .filter(({ text }) => hasHebrew(text) && !isVocalized(text))
      .map((token) => ({
        part,
        token,
        marked: markFor(token, marks.get(part.block.id) ?? NO_MARKS) !== undefined,
      }))
  );
  return {
    targets,
    possible: parts.some(({ tokens }) => tokens.some(({ text }) => hasHebrew(text))),
    active: targets.length > 0 && targets.every(({ marked }) => marked),
  };
}
