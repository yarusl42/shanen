import type { VocabularyEntry } from '@/db/schema';
import { normalizeSpelling } from '@/features/vocabulary/spelling';
import type { Language } from '@/features/vocabulary/text';
import { currentValue, formsOf } from '@/features/vocabulary/word-forms';

import { getMeanings } from './choices';

const HEBREW_LETTER = /[\u05D0-\u05F2\uFB1D-\uFB4F]/;
const LATIN_LETTER = /^[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]$/;

/** Whether there is a Hebrew spelling to type. */
export function hasHebrew({ hebrew }: Pick<VocabularyEntry, 'hebrew'>): boolean {
  return HEBREW_LETTER.test(normalizeSpelling(hebrew));
}

/**
 * The pronunciation to ask for, or null when the word cannot be asked: it has none, it belongs to
 * an earlier spelling, it is not written in Latin letters, or there is no Hebrew to type.
 */
export function getWritingPrompt(
  entry: Pick<VocabularyEntry, 'hebrew'> & Parameters<typeof formsOf>[0]
): string | null {
  const phonetic = currentValue(formsOf(entry).phonetic, entry.hebrew);
  if (phonetic === null || !hasHebrew(entry)) return null;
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

/** The meanings in a translation, without the punctuation inside them: "ice-cream", "don’t". */
const getMeaningKeys = (english: string) =>
  getMeanings(english)
    .map((meaning) =>
      meaning
        .replace(/['’‘`]/g, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim()
    )
    .filter((key) => key !== '');

/**
 * Whether every meaning in the answer is a saved one: of the target, or of another translation
 * that is known to be right. Nothing is guessed; a synonym that is not saved is wrong.
 */
export function isRightTranslation(answer: string, target: string, accepted: string[]): boolean {
  const known = new Set([target, ...accepted].flatMap(getMeaningKeys));
  const given = getMeaningKeys(answer);
  return given.length > 0 && given.every((key) => known.has(key));
}

export const isRightAnswer = (language: Language, ...answer: Parameters<typeof isRightSpelling>) =>
  (language === 'hebrew' ? isRightSpelling : isRightTranslation)(...answer);

/** Only an answer in the language asked for can be accepted as another right one. */
export function canAccept(answer: string, language: Language): boolean {
  return language === 'hebrew'
    ? HEBREW_LETTER.test(answer)
    : !HEBREW_LETTER.test(answer) && getMeaningKeys(answer).length > 0;
}
