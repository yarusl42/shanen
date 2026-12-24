import { normalizeText } from './text';

const LETTER = '[\\u05D0-\\u05EA]';
/** A geresh belongs to the word between two letters, and at its end after these letters. */
const LOOSE_GERESH = new RegExp(`(?<!${LETTER})'|(?<![גזתץצ])'(?!${LETTER})`, 'g');
const LOOSE_GERSHAYIM = new RegExp(`(?<!${LETTER})"|"(?!${LETTER})`, 'g');

/**
 * Key for comparing a typed Hebrew spelling with the right one. Niqqud, spacing, hyphens and
 * sentence punctuation do not count. Everything that makes another spelling does: each letter,
 * final forms, and the geresh of ג׳ or the gershayim of צה״ל.
 */
export function normalizeSpelling(text: string): string {
  return normalizeText(text)
    .replace(/[’‘׳]/g, "'")
    .replace(/[”“״]/g, '"')
    .replace(LOOSE_GERSHAYIM, ' ')
    .replace(LOOSE_GERESH, ' ')
    .replace(/[^\p{L}\p{N}'"]+/gu, ' ')
    .trim();
}
