import { analyze } from './analysis';
import { applyPrediction, prepareText, type Prediction } from './model';
import reference from './reference.json';

export type Sample = {
  group: string;
  text: string;
  niqqud: string;
  phonetic: string;
  /** Whether this device produced the same marks as the original implementation. */
  matches: boolean;
};

export const SAMPLE_COUNT = reference.length;

/** Runs the model on the reference texts and compares the result with the saved reference. */
export async function* checkSamples(
  predict: (ids: number[]) => Promise<Prediction>
): AsyncGenerator<Sample> {
  for (const { group, text, marked } of reference) {
    const prepared = prepareText(text);
    const prediction = await predict(prepared.ids);
    const { niqqud, phonetic } = analyze(text, prepared, prediction);
    const result = applyPrediction(prepared, prediction)
      .map(({ char, marks }) => char + marks)
      .join('');
    yield { group, text, niqqud, phonetic, matches: result === marked };
  }
}
