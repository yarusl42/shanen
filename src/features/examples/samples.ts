import type { Example, ExampleService } from './service';

/** Common words, words with two meanings, inflected forms and idioms. */
export const SAMPLES: [hebrew: string, english: string][] = [
  ['כלב', 'dog'],
  ['ספר', 'book'],
  ['ספר', 'barber'],
  ['בירה', 'beer'],
  ['בירה', 'capital city'],
  ['להחליט', 'to decide'],
  ['ויתרתי', 'I gave up'],
  ['עייפה', 'tired (feminine)'],
  ['אחריות', 'warranty'],
  ['בסופו של דבר', 'eventually, in the end'],
  ['יצא מהכלים', 'he lost his temper'],
  ['כל הכבוד', 'well done'],
];

export type SampleResult = {
  hebrew: string;
  english: string;
  /** Null when the model gave no usable sentence. */
  example: Example | null;
};

export async function* writeSamples(
  service: Pick<ExampleService, 'generate'>,
  signal: AbortSignal
): AsyncGenerator<SampleResult> {
  for (const [hebrew, english] of SAMPLES) {
    let example: Example | null = null;
    try {
      example = await service.generate(hebrew, english, { signal });
    } catch (error) {
      const noSentence =
        typeof error === 'object' && error !== null && 'code' in error && error.code === 'no-sentence';
      if (!noSentence) throw error;
    }
    yield { hebrew, english, example };
  }
}
