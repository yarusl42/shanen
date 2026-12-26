import type { VocabularyEntry } from '@/db/schema';
import { normalizeText } from '@/features/vocabulary/text';

import { tokenize } from './tokens';

/** Words of a phrase can have only these between them. */
const GAP = /^[\s\u05BE-]*$/;

const wordsOf = (text: string) => tokenize(normalizeText(text)).map((token) => token.text);

/** Finds words and phrases of a dictionary in a text, by the same rules as the duplicate check. */
export type SavedWords = (text: string) => number[];

/**
 * It does not matter where a word was saved, only that the dictionary has it. Returns the numbers
 * of the words, as in tokenize().
 */
export function createSavedWords(
  entries: Pick<VocabularyEntry, 'hebrewNormalized' | 'englishNormalized'>[]
): SavedWords {
  /** The phrases that begin with a word. */
  const phrases = new Map<string, string[][]>();
  for (const { hebrewNormalized, englishNormalized } of entries) {
    for (const side of [hebrewNormalized, englishNormalized]) {
      const words = wordsOf(side);
      if (words.length === 0) continue;
      const others = phrases.get(words[0]);
      if (others) others.push(words);
      else phrases.set(words[0], [words]);
    }
  }
  return (text) => {
    if (phrases.size === 0) return [];
    const tokens = tokenize(text);
    const keys = tokens.map((token) => normalizeText(token.text));
    const found = new Set<number>();
    keys.forEach((key, start) => {
      for (const words of phrases.get(key) ?? []) {
        const matches = words.every(
          (word, index) =>
            keys[start + index] === word &&
            (index === 0 || GAP.test(text.slice(tokens[start + index - 1].end, tokens[start + index].start)))
        );
        if (matches) words.forEach((_, index) => found.add(start + index));
      }
    });
    return [...found].sort((a, b) => a - b);
  };
}
