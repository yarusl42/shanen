import vocabulary from './vocabulary.json';

/**
 * Input and output of the Phonikud model, ported from the phonikud-onnx 1.0.6 Python package.
 * The model reads one token per character and predicts the marks of every Hebrew letter.
 */

/** What the native module returns: one number per token. */
export type Prediction = {
  /** Index into NIKUD_CLASSES. */
  niqqud: number[];
  /** 0: shin, 1: sin. Only meaningful for ש. */
  shin: number[];
  /** Bits: 1 stress, 2 vocal shva, 4 end of a prefix such as ה or ל. */
  marks: number[];
};

/** A character of the original text, with the marks the model adds to it. */
export type Unit = {
  char: string;
  /** Position in the original text. */
  start: number;
  /** Position after the character and any vowel points it already had. */
  end: number;
  marks: string;
};

/** The model accepts 2048 tokens. The limit is lower to keep time and memory use reasonable. */
export const MAX_TOKENS = 512;

const UNKNOWN = 0;
const START = 1;
const END = 2;
const FIRST_CHARACTER_ID = 6;
const CHARACTER_IDS = new Map(
  Array.from(vocabulary, (char, index) => [char, FIRST_CHARACTER_ID + index])
);

/** Everything the tokenizer does not replace by [UNK]. */
const KNOWN_RANGES =
  /[\u0590-\u05FF\u0000-\u007F\u200C-\u203F\u20A0-\u20BF\u2200-\u22FF\u2150-\u218B\uFB00-\uFB4F]/;

export const STRESS = '\u05AB';
export const VOCAL_SHVA = '\u05BD';
export const PREFIX = '|';

const MATRES = 1;
const D = '\u05BC';
const VOWELS = ['\u05B0', '\u05B1', '\u05B2', '\u05B3', '\u05B4', '\u05B5', '\u05B6', '\u05B7', '\u05B8', '\u05B9', '\u05BA', '\u05BB'];
const NIKUD_CLASSES = ['', '', D, ...VOWELS, ...VOWELS.map((vowel) => D + vowel), '\u05C7', D + '\u05C7'];

/** Vowel points and accents. Unlike the reference, maqaf, paseq and sof pasuq are kept. */
const POINT = /[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7]/;
const LETTER = /[\u05D0-\u05EA]/;

export type PreparedText = {
  ids: number[];
  units: Unit[];
  /** For every unit the position of its token, or -1. */
  tokens: number[];
};

/** Splits the text into characters and token ids. Existing niqqud is left out: it is predicted. */
export function prepareText(text: string): PreparedText {
  const ids = [START];
  const units: Unit[] = [];
  const tokens: number[] = [];
  let position = 0;
  let foreign = false;
  // Splits presentation forms such as U+FB2A. They may be longer than in the original text.
  for (const original of text) {
    const start = position;
    position += original.length;
    for (const char of original.normalize('NFC')) {
      if (POINT.test(char)) {
        if (units.length > 0) units[units.length - 1].end = position;
        continue;
      }
      units.push({ char, start, end: position, marks: '' });
      // The model was trained without maqaf.
      const token = char === '\u05BE' ? '-' : char.normalize('NFKC').toLowerCase();
      if (KNOWN_RANGES.test(token) && token.length === 1) {
        tokens.push(ids.length);
        ids.push(CHARACTER_IDS.get(token) ?? UNKNOWN);
        foreign = false;
      } else {
        // A run of foreign characters is a single unknown token.
        if (!foreign) ids.push(UNKNOWN);
        tokens.push(-1);
        foreign = true;
      }
    }
  }
  ids.push(END);
  return { ids, units, tokens };
}

/** Adds the predicted marks to the letters. */
export function applyPrediction({ units, tokens }: PreparedText, prediction: Prediction): Unit[] {
  return units.map((unit, index) => {
    const token = tokens[index];
    if (token < 0 || !LETTER.test(unit.char)) return unit;
    const niqqud = prediction.niqqud[token];
    if (niqqud === MATRES && 'אוי'.includes(unit.char)) return unit;
    const bits = prediction.marks[token];
    const marks =
      (unit.char === 'ש' ? (prediction.shin[token] === 1 ? '\u05C2' : '\u05C1') : '') +
      NIKUD_CLASSES[niqqud] +
      (bits & 1 ? STRESS : '') +
      (bits & 2 ? VOCAL_SHVA : '') +
      (bits & 4 ? PREFIX : '');
    return { ...unit, marks };
  });
}
