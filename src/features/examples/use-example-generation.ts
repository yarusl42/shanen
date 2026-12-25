import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';

import { TranslationError } from '@/features/translation/service';
import { useTranslation } from '@/features/translation/translation-provider';
import type { GeneratedExample, VocabularyDraft } from '@/features/vocabulary/repository';

import { useExamples } from './example-provider';
import { ExampleError, GENERATOR_VERSION, type ExampleErrorCode } from './service';
import { writeExample } from './write-example';

const confirmReplace = (current: string, suggestion: string) =>
  new Promise<boolean>((resolve) =>
    Alert.alert(
      'Replace your example?',
      `Yours: ${current}\nGenerated: ${suggestion}\n\nIts translation is replaced too.`,
      [
        { text: 'Keep mine', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Replace', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) }
    )
  );

const ERRORS: Partial<Record<ExampleErrorCode, string>> = {
  'too-long': 'This text is too long for an example. You can enter one yourself.',
  'no-hebrew': 'The Hebrew field has no Hebrew letters.',
  'no-sentence': 'No usable sentence came out. Try again, or enter one yourself.',
  busy: 'A transcript is being made, which needs the memory. Try again when it is done.',
  failed: 'Could not generate an example. Try again, or enter one yourself.',
};

/** Fills the example fields of the word dialog. Nothing changes until a sentence is accepted. */
export function useExampleGeneration(
  draft: VocabularyDraft,
  generated: GeneratedExample | null,
  apply: (fields: Partial<VocabularyDraft>, generated: GeneratedExample | null) => void
) {
  const router = useRouter();
  const { service, state } = useExamples();
  const { service: translation } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The sentence in which the word was not found. */
  const [doubtful, setDoubtful] = useState<string | null>(null);

  // The dialog stays editable meanwhile, so results are checked against the current text.
  const latest = useRef({ draft, generated });
  useEffect(() => {
    latest.current = { draft, generated };
  }, [draft, generated]);

  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const cancel = () => {
    running.current?.abort();
    running.current = null;
    setBusy(false);
  };

  const generate = async () => {
    if (running.current) return; // One at a time, however often the button is tapped.
    if (state.model !== 'ready') return router.push('/examples'); // Offers the download.
    const controller = new AbortController();
    running.current = controller;
    setBusy(true);
    setError(null);

    const { hebrew, english } = draft;
    try {
      const written = await writeExample(draft, service, translation, controller.signal);
      if (controller.signal.aborted) return;
      const current = latest.current;
      // The example would belong to other words than those in the dialog now.
      if (current.draft.hebrew !== hebrew || current.draft.english !== english) return;

      const existing = current.draft.exampleHebrew.trim();
      const translated = current.draft.exampleEnglish.trim();
      const own = existing ? existing !== current.generated?.text : translated !== '';
      if (own && existing !== written.sentence) {
        const replace = await confirmReplace(existing || translated, written.sentence);
        if (!replace || controller.signal.aborted) return;
      }
      setDoubtful(written.usesWord ? null : written.sentence);
      apply(written.fields, { text: written.sentence, version: GENERATOR_VERSION });
    } catch (reason) {
      if (controller.signal.aborted) return;
      if (reason instanceof TranslationError) {
        if (reason.code === 'failed') {
          setError('Could not translate the word. Enter it in Hebrew and try again.');
        } else {
          router.push('/translation');
        }
        return;
      }
      const code = reason instanceof ExampleError ? reason.code : 'failed';
      if (code === 'model-missing' || code === 'unsupported') router.push('/examples');
      else setError(ERRORS[code] ?? null);
    } finally {
      // After a cancellation another one may be running already.
      if (running.current === controller) {
        running.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  };

  const shown = draft.exampleHebrew.trim();
  const note =
    !shown || shown !== generated?.text
      ? null
      : shown === doubtful
        ? 'Generated, but the word may be missing or replaced by another. Check the sentence.'
        : 'Generated. Check it: the meaning or grammar can be wrong.';

  return {
    generate,
    cancel,
    busy,
    error,
    note,
    // A missing Hebrew word is translated from the English first.
    canGenerate: draft.hebrew.trim()
      ? /[\u05D0-\u05EA]/.test(draft.hebrew)
      : /[A-Za-z]/.test(draft.english),
  };
}
