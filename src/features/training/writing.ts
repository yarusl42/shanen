import type { VocabularyEntry } from '@/db/schema';
import { normalizeSpelling } from '@/features/vocabulary/spelling';
import { currentValue, formsOf } from '@/features/vocabulary/word-forms';

const HEBREW_LETTER = /[\u05D0-\u05F2\uFB1D-\uFB4F]/;
const LATIN_LETTER = /^[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]$/;

/**
 * The pronunciation to ask for, or null when the word cannot be asked: it has none, it belongs to
 * an earlier spelling, it is not written in Latin letters, or there is no Hebrew to type.
 */
export function getWritingPrompt(
  entry: Pick<VocabularyEntry, 'hebrew'> & Parameters<typeof formsOf>[0]
): string | null {
  const phonetic = currentValue(formsOf(entry).phonetic, entry.hebrew);
  if (phonetic === null || !HEBREW_LETTER.test(normalizeSpelling(entry.hebrew))) return null;
  const letters = phonetic.match(/\p{L}/gu) ?? [];
  return letters.length > 0 && letters.every((letter) => LATIN_LETTER.test(letter))
    ? phonetic
    : null;
}

/** The meaning, to tell words that sound the same apart. Null when it would give the answer away. */
export function getWritingHint(entry: Pick<VocabularyEntry, 'english'>): string | null {
  return HEBREW_LETTER.test(entry.english) ? null : entry.english;
}

/** Whether an answer has the right spelling, or one the user accepted for this word before. */
export function isRightSpelling(answer: string, target: string, accepted: string[]): boolean {
  const key = normalizeSpelling(answer);
  return key !== '' && [target, ...accepted].some((spelling) => normalizeSpelling(spelling) === key);
}

/** Only an answer in Hebrew can be accepted as another spelling. */
export function canAccept(answer: string): boolean {
  return HEBREW_LETTER.test(answer);
}
