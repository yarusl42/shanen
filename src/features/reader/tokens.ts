/**
 * Words of a block. They are numbered in the logical order of the text, starting at 0. The numbers
 * are saved with annotations and reading positions, so changing these rules needs a migration.
 */
export type Token = { index: number; start: number; end: number; text: string };

/** Spaces, punctuation, symbols, superscript digits, and the Hebrew maqaf, paseq and sof pasuq. */
const SEPARATOR =
  '\\s\\u0000-\\u002F:-@\\[-`{-\\u00A9\\u00AB-\\u00B4\\u00B6-\\u00B9\\u00BB-\\u00BF\\u05BE\\u05C0\\u05C3\\u05C6\\u05F3\\u05F4\\u2000-\\u209F\\u20A0-\\u2BFF\\u2E00-\\u303F\\uFFFC\\uFFFD\\uFEFF';
const LETTERS = `[^${SEPARATOR}]+`;
/** Inside a word: don't, צה"ל, and at its end after these Hebrew letters: ג'. */
const TOKEN = new RegExp(`${LETTERS}(?:['’׳"”״]${LETTERS})*(?:(?<=[גזתץצ])['’׳])?`, 'g');

export function tokenize(text: string): Token[] {
  return Array.from(text.matchAll(TOKEN), (match, index) => ({
    index,
    start: match.index,
    end: match.index + match[0].length,
    text: match[0],
  }));
}

export function countLetters(text: string): { hebrew: number; latin: number } {
  return {
    hebrew: text.match(/[\u05D0-\u05EA\uFB1D-\uFB4F]/g)?.length ?? 0,
    latin: text.match(/[A-Za-z\u00C0-\u024F]/g)?.length ?? 0,
  };
}

export const hasHebrew = (text: string) => /[\u05D0-\u05EA\uFB1D-\uFB4F]/.test(text);

/** The language of a selection, by the majority of its letters. */
export function languageOf(text: string): 'hebrew' | 'english' {
  const { hebrew, latin } = countLetters(text);
  return hebrew > 0 && hebrew >= latin ? 'hebrew' : 'english';
}

/** Whether the word already has vowel points in the file. One dagesh, as in קלוּת, is not enough. */
export function isVocalized(word: string): boolean {
  const plain = word.normalize('NFC');
  const letters = plain.match(/[\u05D0-\u05EA]/g)?.length ?? 0;
  const vowels = plain.match(/[\u05B0-\u05BB\u05C7]/g)?.length ?? 0;
  return vowels > 0 && vowels >= (letters - 1) / 2;
}

/** Ends of sentences: after the punctuation and any closing quotes, before a space. */
const SENTENCE_END = /(?:[.!?…]+["”״'’)\]]*(?=\s)|\n)/g;
const ABBREVIATION = /(?:^|[\s(])(?:Mr|Mrs|Ms|Dr|St|Prof|etc|e\.g|i\.e|vs|No|[A-Z]|[\u05D0-\u05EA])\.$/;

/** The sentences that contain the given part of the text. */
export function sentenceAround(
  text: string,
  start: number,
  end: number
): { start: number; end: number } {
  let from = 0;
  let to = text.length;
  for (const match of text.matchAll(SENTENCE_END)) {
    const boundary = match.index + match[0].length;
    if (ABBREVIATION.test(text.slice(Math.max(0, boundary - 8), boundary))) continue;
    if (boundary <= start) from = boundary;
    else if (boundary >= end) {
      to = boundary;
      break;
    }
  }
  while (from < start && /\s/.test(text[from])) from++;
  while (to > end && /\s/.test(text[to - 1])) to--;
  return { start: from, end: to };
}
