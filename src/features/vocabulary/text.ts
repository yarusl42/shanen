/** Hebrew cantillation marks and vowel points. Punctuation such as maqaf (U+05BE) is kept. */
const HEBREW_MARKS = /[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7]/g;

/** Invisible characters that often come along with pasted Hebrew: bidi controls, joiners, BOM. */
const INVISIBLE = /[\u034F\u061C\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g;

const HEBREW_LETTER = /[\u05D0-\u05F2\uFB1D-\uFB4F]/;
const LATIN_LETTER = /[A-Za-z\u00C0-\u024F]/;

/**
 * Key used for searching and duplicate checks, never for display. The same rules apply to both
 * languages, so a phrase mixing them ("SMS הודעת") is still matched consistently.
 */
export function normalizeText(text: string): string {
  return text
    .normalize('NFC') // Also splits presentation forms such as U+FB2A into letter + mark.
    .replace(HEBREW_MARKS, '')
    .replace(INVISIBLE, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export type Language = 'hebrew' | 'english';

/** The language of the text, or null when it has letters of both scripts or of neither. */
export function detectLanguage(text: string): Language | null {
  const hebrew = HEBREW_LETTER.test(text);
  const latin = LATIN_LETTER.test(text);
  if (hebrew === latin) return null;
  return hebrew ? 'hebrew' : 'english';
}
