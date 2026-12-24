import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';

import { isStale, type FormName, type WordForm, type WordForms } from '@/features/vocabulary/word-forms';

import { usePhonetics } from './phonetics-provider';
import { GENERATOR_VERSION, PhoneticsError, type PhoneticsErrorCode } from './service';

const confirmReplace = (current: string, suggestion: string) =>
  new Promise<boolean>((resolve) =>
    Alert.alert(
      'Replace your text?',
      `Yours: ${current}\nGenerated: ${suggestion}`,
      [
        { text: 'Keep mine', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Replace', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) }
    )
  );

const ERRORS: Partial<Record<PhoneticsErrorCode, string>> = {
  'too-long': 'This text is too long to generate. You can enter it yourself.',
  failed: 'Could not generate this. You can enter it yourself.',
};

type Words = { hebrew: string; exampleHebrew: string };

/** Fills the niqqud or pronunciation field of the word dialog. */
export function useFormGeneration(
  words: Words,
  forms: WordForms,
  setForm: (name: FormName, form: WordForm) => void
) {
  const router = useRouter();
  const { service } = usePhonetics();
  const [busyForm, setBusyForm] = useState<FormName | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The dialog stays editable meanwhile, so results are checked against the current text.
  const current = useRef({ words, forms });
  useEffect(() => {
    current.current = { words, forms };
  }, [words, forms]);

  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const generate = async (name: FormName) => {
    if (running.current) return; // One at a time, however often the button is tapped.
    const controller = new AbortController();
    running.current = controller;
    setBusyForm(name);
    setError(null);

    const source = words.hebrew;
    try {
      const options = { context: words.exampleHebrew, signal: controller.signal };
      const value = await (name === 'niqqud'
        ? service.addNiqqud(source, options)
        : service.phoneticTransliteration(source, options));
      const { words: latest, forms: latestForms } = current.current;
      if (latest.hebrew !== source) return; // The Hebrew text was edited in the meantime.
      const existing = latestForms[name];
      if (existing?.origin === 'manual' && existing.value.trim() !== '') {
        if (existing.value.trim() === value && !isStale(existing, source)) return;
        const replace = await confirmReplace(existing.value.trim(), value);
        if (!replace || controller.signal.aborted) return;
      }
      setForm(name, { value, origin: 'generated', source, version: GENERATOR_VERSION });
    } catch (reason) {
      const code = reason instanceof PhoneticsError ? reason.code : 'failed';
      if (code === 'cancelled') return;
      if (code === 'model-missing' || code === 'unsupported') router.push('/phonetics');
      else setError(ERRORS[code] ?? null);
    } finally {
      running.current = null;
      if (!controller.signal.aborted) setBusyForm(null);
    }
  };

  return { generate, busyForm, error };
}
