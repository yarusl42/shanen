import type { TranslationService } from '@/features/translation/service';
import type { VocabularyDraft } from '@/features/vocabulary/repository';

import type { ExampleService } from './service';

type Fields = Partial<VocabularyDraft>;

export type WrittenExample = {
  sentence: string;
  /** False when the word was not recognized in the sentence. */
  usesWord: boolean;
  /** What to put in the dialog: the example, its translation, and a missing Hebrew or English word. */
  fields: Fields;
};

/**
 * Generates an example for the words in the dialog. A side of the word that is still empty is
 * translated first, so the model always gets a Hebrew word and its meaning. The translation of the
 * example is a bonus: without the translation model it is left empty for the user.
 */
export async function writeExample(
  draft: Pick<VocabularyDraft, 'hebrew' | 'english'>,
  examples: Pick<ExampleService, 'generate'>,
  translation: Pick<TranslationService, 'translate' | 'getState'>,
  signal: AbortSignal,
  /** Text around the word that shows which meaning is wanted. */
  context?: string
): Promise<WrittenExample> {
  const fields: Fields = {};
  let hebrew = draft.hebrew.trim();
  let english = draft.english.trim();
  if (!hebrew) {
    hebrew = await translation.translate(english, 'en', 'he', signal);
    fields.hebrew = hebrew;
  } else if (!english && translation.getState().model === 'ready') {
    // The sentence is possible without it, only less certain to show the right meaning.
    english = await translation.translate(hebrew, 'he', 'en', signal).catch(() => '');
    if (english) fields.english = english;
  }

  const { sentence, usesWord } = await examples.generate(hebrew, english, { context, signal });
  fields.exampleHebrew = sentence;
  fields.exampleEnglish =
    translation.getState().model === 'ready'
      ? await translation.translate(sentence, 'he', 'en', signal).catch(() => '')
      : '';
  return { sentence, usesWord, fields };
}
