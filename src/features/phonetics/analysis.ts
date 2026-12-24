import { normalizeText } from '@/features/vocabulary/text';

import { applyPrediction, prepareText, type Prediction, type PreparedText, type Unit } from './model';
import { pronounce, toNiqqud } from './phonemizer';

/** One Hebrew word. `start` and `end` are its position in the text that was analyzed. */
export type AnalyzedWord = {
  text: string;
  start: number;
  end: number;
  niqqud: string;
  phonetic: string;
  /** For debugging. */
  ipa: string;
};

export type Analysis = {
  words: AnalyzedWord[];
  /** The whole text with niqqud. Everything except the vowel points is as in the original. */
  niqqud: string;
  /** The whole text with every Hebrew word in Latin letters. */
  phonetic: string;
};

const LETTER = /[\u05D0-\u05EA]/;
const GERESH = /['’׳]/;
const GERSHAYIM = /["”״]/;

/** The end of the word starting at `start`, both as positions in the list. */
function findWordEnd(units: Unit[], start: number): number {
  let end = start;
  while (end < units.length) {
    const { char } = units[end];
    const next = units[end + 1]?.char ?? '';
    const insideWord = LETTER.test(next);
    if (LETTER.test(char)) end++;
    else if (GERSHAYIM.test(char) && insideWord) end++;
    // At the end of a word it is a geresh after these letters, and a quotation mark otherwise.
    else if (GERESH.test(char) && (insideWord || 'גזתץצ'.includes(units[end - 1].char))) end++;
    else break;
  }
  return end;
}

const PUNCTUATION: Record<string, string> = { '־': '-', '״': '"', '׳': "'", '׃': ':' };

/** Turns the prediction for a prepared text into words and complete texts. */
export function analyze(text: string, prepared: PreparedText, prediction: Prediction): Analysis {
  const units = applyPrediction(prepared, prediction);
  const words: AnalyzedWord[] = [];
  let niqqud = '';
  let phonetic = '';
  for (let i = 0; i < units.length; ) {
    if (!LETTER.test(units[i].char)) {
      niqqud += units[i].char;
      phonetic += PUNCTUATION[units[i].char] ?? units[i].char;
      i++;
      continue;
    }
    const end = findWordEnd(units, i);
    const letters = units.slice(i, end);
    const marked = letters
      .map(({ char, marks }) => (GERESH.test(char) ? "'" : char) + marks)
      .join('');
    const pronunciation = pronounce(marked);
    const word: AnalyzedWord = {
      start: letters[0].start,
      end: letters[letters.length - 1].end,
      text: text.slice(letters[0].start, letters[letters.length - 1].end),
      niqqud: letters.map(({ char, marks }) => char + toNiqqud(marks)).join(''),
      phonetic: pronunciation.latin,
      ipa: pronunciation.ipa,
    };
    words.push(word);
    niqqud += word.niqqud;
    phonetic += word.phonetic;
    i = end;
  }
  return { words, niqqud, phonetic };
}

/**
 * Where `text` occurs as whole words in `context`, or null. Vowel points are ignored. Used to let
 * an example sentence decide between words with the same spelling.
 */
export function findInContext(text: string, context: string): { start: number; end: number } | null {
  const compact = (value: string) => prepareText(value).units;
  const needle = compact(text);
  const haystack = compact(context);
  if (needle.length === 0) return null;
  const isPartOfWord = (unit: Unit | undefined) => unit !== undefined && /[\u05D0-\u05EA'"׳״]/.test(unit.char);
  for (let i = 0; i + needle.length <= haystack.length; i++) {
    if (isPartOfWord(haystack[i - 1]) || isPartOfWord(haystack[i + needle.length])) continue;
    if (needle.every(({ char }, offset) => haystack[i + offset].char === char)) {
      return { start: haystack[i].start, end: haystack[i + needle.length - 1].end };
    }
  }
  return null;
}

/** Whether forms generated for one text still apply to another one. */
export function isSameSource(a: string, b: string): boolean {
  return normalizeText(a) === normalizeText(b);
}
