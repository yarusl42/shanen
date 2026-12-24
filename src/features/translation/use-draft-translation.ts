import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';

import type { VocabularyDraft } from '@/features/vocabulary/repository';

import { canTranslateInto, sourceOf } from './draft-fields';
import { LANGUAGE_CODES, TranslationError } from './service';
import { useTranslation } from './translation-provider';

type Field = keyof VocabularyDraft;

const confirmReplace = (current: string, suggestion: string) =>
  new Promise<boolean>((resolve) =>
    Alert.alert(
      'Replace your text?',
      `Yours: ${current}\nTranslation: ${suggestion}`,
      [
        { text: 'Keep mine', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Replace', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) }
    )
  );

/** Fills a field of the word dialog with the translation of its opposite-language field. */
export function useDraftTranslation(
  draft: VocabularyDraft,
  setField: (field: Field, value: string) => void
) {
  const router = useRouter();
  const { service } = useTranslation();
  const [busyField, setBusyField] = useState<Field | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The dialog stays editable during a translation, so results are checked against current text.
  const draftRef = useRef(draft);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const translateInto = async (target: Field) => {
    if (running.current) return; // One at a time, however often the button is tapped.
    const controller = new AbortController();
    running.current = controller;
    setBusyField(target);
    setError(null);

    const source = sourceOf(target);
    const sourceText = draft[source.field];
    try {
      const suggestion = await service.translate(
        sourceText,
        LANGUAGE_CODES[source.language],
        LANGUAGE_CODES[source.language === 'hebrew' ? 'english' : 'hebrew'],
        controller.signal
      );
      const current = draftRef.current;
      if (current[source.field] !== sourceText) return; // The translated text was edited.
      const existing = current[target].trim();
      if (existing === suggestion) return;
      if (existing) {
        // An example typed in the meantime is always kept.
        if (!canTranslateInto(current, target)) return;
        const replace = await confirmReplace(existing, suggestion);
        if (!replace || controller.signal.aborted) return;
      }
      setField(target, suggestion);
    } catch (reason) {
      const code = reason instanceof TranslationError ? reason.code : 'failed';
      if (code === 'cancelled') return;
      if (code === 'failed') {
        setError('Could not translate this. You can enter the translation yourself.');
      } else {
        router.push('/translation'); // Explains what is missing and offers the download.
      }
    } finally {
      running.current = null;
      if (!controller.signal.aborted) setBusyField(null);
    }
  };

  return { translateInto, busyField, error };
}
