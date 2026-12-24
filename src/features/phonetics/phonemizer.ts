import { PREFIX, STRESS, VOCAL_SHVA } from './model';

/**
 * Letters with Phonikud's marks to IPA, ported from the phonikud 0.4.1 Python package
 * (https://github.com/thewh1teagle/phonikud, CC BY 4.0). Left out: expanding numbers and dates
 * into words, and the rules for marks the model never produces.
 */

const SHVA = '\u05B0';
const HATAF_KAMATZ = '\u05B3';
const HIRIK = '\u05B4';
const TSERE = '\u05B5';
const SEGOL = '\u05B6';
const PATAH = '\u05B7';
const KAMATZ = '\u05B8';
const HOLAM = '\u05B9';
const KUBUTS = '\u05BB';
const DAGESH = '\u05BC';
const SIN = '\u05C2';
const STRESS_IPA = 'ˈ';

/** Single characters while the rules run, so that ת + ש is not taken for צ׳. */
const CH = 'ʧ';
const J = 'ʤ';

const GERESH: Record<string, string> = { ג: J, ז: 'ʒ', ת: 'ta', צ: CH, ץ: CH };
const DAGESH_CONSONANTS: Record<string, string> = { ב: 'b', כ: 'k', פ: 'p' };
const CONSONANTS: Record<string, string> = {
  א: 'ʔ', ב: 'v', ג: 'ɡ', ד: 'd', ה: 'h', ו: 'v', ז: 'z', ח: 'χ', ט: 't', י: 'j', ך: 'χ',
  כ: 'χ', ל: 'l', ם: 'm', מ: 'm', ן: 'n', נ: 'n', ס: 's', ע: 'ʔ', פ: 'f', ף: 'f', ץ: 'ts',
  צ: 'ts', ק: 'k', ר: 'ʁ', ש: 'ʃ', ת: 't',
};
const MARKS: Record<string, string> = {
  [HIRIK]: 'i', '\u05B1': 'e', [TSERE]: 'e', [SEGOL]: 'e', '\u05B2': 'a', [PATAH]: 'a',
  '\u05C7': 'o', [HOLAM]: 'o', '\u05BA': 'o', [KUBUTS]: 'u', [HATAF_KAMATZ]: 'o', [KAMATZ]: 'a',
  [STRESS]: STRESS_IPA, [VOCAL_SHVA]: 'e',
};

/** `marks` has everything, `points` leaves out stress, vocal shva and prefix marks. */
type Letter = { char: string; marks: string; points: string };

const has = (text: string, ...marks: string[]) => marks.some((mark) => text.includes(mark));

function toLetter(char: string, marks: string): Letter {
  // NFD puts the marks into canonical order; the rules rely on it.
  const ordered = marks.normalize('NFD');
  return { char, marks: ordered, points: ordered.replace(/[\u05AB\u05BD|]/g, '') };
}

function parseLetters(word: string): Letter[] {
  return Array.from(word.matchAll(/([\u05D0-\u05EA])([\u0591-\u05C7'|]*)/g), ([, char, marks]) =>
    toLetter(char, marks)
  );
}

const VOWEL_POINT = /[\u05B1-\u05BB\u05C7\u05BD]/;

/** Index of the first letter of the last syllable. */
function findLastSyllable(letters: Letter[]): number {
  let syllables = 0;
  let lastStart = 0;
  let start = 0;
  let current = 0; // Letters in the syllable being built.
  let hasVowel = false;
  const close = () => {
    syllables++;
    lastStart = start;
    start += current;
    current = 0;
  };
  for (let i = 0; i < letters.length; ) {
    const { char, marks } = letters[i];
    const vowel =
      VOWEL_POINT.test(marks) || (char === 'ו' && marks === DAGESH) || (i === 0 && has(marks, SHVA));
    if (vowel && hasVowel) close();
    current++;
    if (vowel) hasVowel = true;
    const vavAhead = letters[i + 2]?.char === 'ו';
    const secondVavAhead = letters[i + 3]?.char === 'ו';
    i++;
    if (vavAhead && secondVavAhead) {
      current++; // The letter before the two vavs ends its syllable.
      close();
      current = 2;
      i += 3;
      hasVowel = true;
    } else if (vavAhead && letters[i + 1].points) {
      close();
      hasVowel = false;
    }
  }
  if (current > 0) close();
  return syllables === 0 ? 0 : lastStart;
}

/** Puts the stress mark directly before the first vowel. */
function placeStress(phonemes: string): string {
  if (!phonemes.includes(STRESS_IPA) || !/[aeiou]/.test(phonemes)) return phonemes;
  return phonemes.replaceAll(STRESS_IPA, '').replace(/[aeiou]/, `${STRESS_IPA}$&`);
}

/** The sound of ו with its vowel, or null when it depends on the letters around it. */
function vavWithVowel(points: string): string | null {
  if (has(points, PATAH, KAMATZ)) return 'va';
  if (has(points, TSERE, SEGOL)) return 've';
  if (has(points, HOLAM)) return 'o';
  if (has(points, KUBUTS, DAGESH)) return 'u';
  return null;
}

/** Returns null when the general rule applies. */
function phonemizeVav(cur: Letter, prev?: Letter, next?: Letter): [string, number] | null {
  const { points } = cur;
  if (prev && has(prev.points, SHVA) && has(points, HOLAM)) return ['vo', 0];
  if (next?.char === 'ו') {
    if (has(points + next.points, HOLAM)) return ['vo', 1];
    if (points === next.points) return ['vu', 1];
    if (has(points, HIRIK)) return ['vi', 0];
    if (has(points, SHVA) && !next.points) return ['v', 0];
    if (has(points, KAMATZ, PATAH)) return ['va', 0];
    if (has(points, TSERE, SEGOL)) return ['ve', 0];
    return null;
  }
  const sound = vavWithVowel(points);
  if (sound !== null) return [sound, 0];
  if (has(points, SHVA) && !prev) return ['ve', 0];
  if (has(points, HIRIK)) return ['vi', 0];
  return [next && !points ? '' : 'v', 0];
}

/** Returns the sound of a letter and how many following letters it includes. */
function phonemizeLetter(cur: Letter, prev?: Letter, next?: Letter): [string, number] {
  const { char, points, marks } = cur;
  const stress = has(marks, STRESS) ? STRESS_IPA : '';
  const vowels = Array.from(marks, (mark) => MARKS[mark] ?? '').join('');
  const kamatzKatan =
    has(points, KAMATZ) && next !== undefined && has(next.points, HATAF_KAMATZ) ? 'o' : '';
  const withVowels = (consonant: string): [string, number] => [
    placeStress(consonant + (kamatzKatan ? kamatzKatan + stress : vowels)),
    0,
  ];

  if (has(points, "'") && char in GERESH) {
    return char === 'ת' ? [placeStress(GERESH[char] + kamatzKatan + stress), 0] : withVowels(GERESH[char]);
  }
  if (has(points, DAGESH) && char in DAGESH_CONSONANTS) return withVowels(DAGESH_CONSONANTS[char]);
  if (char === 'ו') {
    const vav = phonemizeVav(cur, prev, next);
    return vav ? [placeStress(vav[0] + kamatzKatan + stress), vav[1]] : withVowels('v');
  }
  if (char === 'ש' && has(points, SIN)) {
    if (next?.char === 'ש' && !next.points && has(points, PATAH, KAMATZ)) {
      return [placeStress('sa' + stress), 1];
    }
    return withVowels('s');
  }
  if (char === 'ש' && !points && prev && has(prev.points, SIN)) return withVowels('s');
  if (!next && has(points, PATAH)) {
    // Patah gnuva: at the end of a word the vowel comes first.
    const sound = { ח: 'aχ', ה: 'ah', ע: 'a' }[char];
    if (sound) return [placeStress(sound + stress), 0];
  }
  if (char === 'א' && !points && prev && next && next.char !== 'ו') return withVowels('');
  if (
    char === 'י' &&
    !points &&
    prev &&
    next &&
    prev.char + prev.points !== 'א' + TSERE &&
    !(next.char === 'ו' && next.points && !has(next.points, SHVA))
  ) {
    return withVowels('');
  }
  return withVowels(CONSONANTS[char]);
}

/** Sounds of one word, with CH and J as single characters. */
function phonemizeWord(word: string): string {
  const letters = parseLetters(word);
  if (letters.length > 0 && !word.includes(STRESS)) {
    // Without a predicted stress it is on the last syllable.
    const index = findLastSyllable(letters);
    letters[index] = toLetter(letters[index].char, letters[index].marks + STRESS);
  }
  let phonemes = '';
  for (let i = 0; i < letters.length; ) {
    const [sound, extra] = phonemizeLetter(letters[i], letters[i - 1], letters[i + 1]);
    phonemes += sound;
    i += 1 + extra;
  }
  return phonemes.replace(/ʔ$/, '').replace(/h$/, '').replace(/ˈh$/, '').replace(/ij$/, 'i');
}

const LATIN: Record<string, string> = {
  ʔ: "'", ɡ: 'g', χ: 'kh', j: 'y', ʁ: 'r', ʃ: 'sh', ʒ: 'zh', [CH]: 'ch', [J]: 'j',
};
const ACCENTED: Record<string, string> = { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú' };

/**
 * The app's own readable spelling; see docs/phonetics.md. The stressed vowel gets an accent when
 * the word has more than one vowel.
 */
function toLatin(phonemes: string): string {
  const accents = (phonemes.match(/[aeiou]/g)?.length ?? 0) > 1;
  return phonemes
    .replace(/^ˈ?ʔ/, (start) => start.replace('ʔ', '')) // Silent in practice.
    .replace(/ˈ([aeiou])/g, (_, vowel: string) => (accents ? ACCENTED[vowel] : vowel))
    .replaceAll(STRESS_IPA, '')
    .replace(/[^a-záéíóú]|j/g, (sound) => LATIN[sound] ?? sound);
}

export type Pronunciation = { ipa: string; latin: string };

/** `word`: Hebrew letters followed by their marks, as made by applyPrediction(). */
export function pronounce(word: string): Pronunciation {
  const phonemes = phonemizeWord(word);
  return {
    ipa: phonemes.replaceAll(CH, 'tʃ').replaceAll(J, 'dʒ'),
    latin: toLatin(phonemes),
  };
}

/** Marks of normal written niqqud in Unicode order, without Phonikud's own additions. */
export function toNiqqud(marks: string): string {
  return marks.replaceAll(STRESS, '').replaceAll(VOCAL_SHVA, '').replaceAll(PREFIX, '').normalize('NFC');
}
