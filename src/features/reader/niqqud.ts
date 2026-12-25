import { MAX_TOKENS } from '@/features/phonetics/model';
import type { PhoneticsService } from '@/features/phonetics/service';
import { normalizeText } from '@/features/vocabulary/text';

import type { NiqqudState } from './render';
import type { Mark } from './repository';
import { sentenceAround, type Token } from './tokens';

/** The words with niqqud do not match the words in the text. Nothing may be changed then. */
export class AlignmentError extends Error {}

/** Leaves room for the characters the model adds at both ends. */
const MAX_CONTEXT = MAX_TOKENS - 12;
/** Kept free on both sides of the words when a sentence is too long for the model. */
const MARGIN = 100;

type Group = { start: number; end: number; tokens: Token[] };

/** Puts words into sentences, or into pieces of them that the model can read at once. */
export function groupBySentence(text: string, tokens: Token[]): Group[] {
  const groups: Group[] = [];
  for (const token of tokens) {
    const last = groups.at(-1);
    if (last && token.start >= last.start && token.end <= last.end) {
      last.tokens.push(token);
      continue;
    }
    let { start, end } = sentenceAround(text, token.start, token.end);
    if (end - start > MAX_CONTEXT) {
      start = Math.max(start, token.start - MARGIN);
      end = Math.min(end, start + MAX_CONTEXT);
      // Not in the middle of a word, unless the word is longer than that.
      while (start < token.start && !/\s/.test(text[start - 1] ?? ' ')) start++;
      while (end > token.end && !/\s/.test(text[end] ?? ' ')) end--;
    }
    groups.push({ start, end, tokens: [token] });
  }
  return groups;
}

/**
 * Niqqud for the selected words that have none yet, read in their sentences. The result differs
 * from the text in vowel points only; anything else is an AlignmentError.
 */
export async function createMarks(
  { targets }: NiqqudState,
  phonetics: Pick<PhoneticsService, 'analyze'>,
  signal: AbortSignal
): Promise<Mark[]> {
  const byBlock = new Map<string, { text: string; tokens: Token[] }>();
  for (const { part, token, marked } of targets) {
    if (marked) continue;
    const entry = byBlock.get(part.block.id) ?? { text: part.block.text, tokens: [] };
    entry.tokens.push(token);
    byBlock.set(part.block.id, entry);
  }

  const marks: Mark[] = [];
  for (const [blockId, { text, tokens }] of byBlock) {
    for (const group of groupBySentence(text, tokens)) {
      const { words } = await phonetics.analyze(text.slice(group.start, group.end), { signal });
      for (const token of group.tokens) {
        let value = '';
        let position = token.start;
        for (const word of words) {
          const start = word.start + group.start;
          const end = word.end + group.start;
          if (end <= token.start || start >= token.end) continue;
          if (start < position || end > token.end) throw new AlignmentError('A word was split');
          value += text.slice(position, start) + word.niqqud;
          position = end;
        }
        value += text.slice(position, token.end);
        if (normalizeText(value) !== normalizeText(token.text)) {
          throw new AlignmentError('The letters changed');
        }
        // A word the model leaves without vowel points still counts as done.
        marks.push({ blockId, token: token.index, original: token.text, value });
      }
    }
  }
  return marks;
}
