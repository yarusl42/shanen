import { useRouter, type Href } from 'expo-router';
import { useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from 'react-native';

import { DialogScreen, dialogStyles } from '@/components/dialog-screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { GenerateButton } from '@/features/examples/generate-button';
import { useExampleGeneration } from '@/features/examples/use-example-generation';
import { OriginalSpeech } from '@/features/media/original-speech';
import { useMedia } from '@/features/media/media-provider';
import type { Heard } from '@/features/media/repository';
import { useFormGeneration } from '@/features/phonetics/use-form-generation';
import { SpeechButton } from '@/features/speech/speech-button';
import { AcceptedAnswers } from '@/features/training/accepted-answers';
import { WordProgress } from '@/features/training/word-progress';
import { canTranslateInto } from '@/features/translation/draft-fields';
import { TranslateButton } from '@/features/translation/translate-button';
import { useDraftTranslation } from '@/features/translation/use-draft-translation';

import { DuplicateNotice } from './duplicate-notice';
import { EntryField } from './entry-field';
import {
  generatedExampleOf,
  type GeneratedExample,
  type SaveOptions,
  type SaveResult,
  type VocabularyDraft,
} from './repository';
import { detectLanguage, type Language } from './text';
import { useVocabulary } from './vocabulary-provider';
import { WordFormField } from './word-form-field';
import { formsOf, NO_FORMS, type FormName, type WordForm, type WordForms } from './word-forms';

type Props = {
  /** The entry to edit. Without it the screen adds a new entry. */
  id?: string;
  /** Text to start a new entry with, placed in the field of its language. */
  prefill?: string;
  /** The language of `prefill`, for text that mixes both. */
  language?: Language;
  /** A Hebrew example to start a new entry with. The user can change it like any other. */
  example?: string;
  /** Where the word is said in a recording. */
  heard?: Heard;
  /** Where to go after saving or deleting. */
  returnTo?: Href;
  /** Other entries are opened with these too, so that they return to the same place. */
  returnParams?: Record<string, string>;
};

function newDraft(
  prefill: string,
  language: Language | null,
  exampleHebrew: string
): VocabularyDraft {
  const hebrew = language === 'hebrew';
  return {
    hebrew: hebrew ? prefill : '',
    english: hebrew ? '' : prefill,
    exampleHebrew,
    exampleEnglish: '',
  };
}

export function EntryScreen({
  id,
  prefill = '',
  language,
  example: exampleText = '',
  heard,
  returnTo = '/',
  returnParams,
}: Props) {
  const router = useRouter();
  const { repository, setQuery } = useVocabulary();
  const { repository: media } = useMedia();
  const [source, setSource] = useState(() => (id === undefined ? (heard ?? null) : media.getSource(id)));
  const scrollRef = useRef<ScrollViewInstance>(null);

  const [existing] = useState(() => (id === undefined ? null : repository.get(id)));
  const [draft, setDraft] = useState<VocabularyDraft>(() =>
    existing
      ? {
          hebrew: existing.hebrew,
          english: existing.english,
          exampleHebrew: existing.exampleHebrew ?? '',
          exampleEnglish: existing.exampleEnglish ?? '',
        }
      : newDraft(prefill, language ?? detectLanguage(prefill), exampleText)
  );
  const [forms, setForms] = useState<WordForms>(() => (existing ? formsOf(existing) : NO_FORMS));
  const [generatedExample, setGeneratedExample] = useState<GeneratedExample | null>(() =>
    existing ? generatedExampleOf(existing) : null
  );
  const [problem, setProblem] = useState<Exclude<SaveResult, { status: 'saved' }> | null>(null);

  const editing = id !== undefined;
  const missing = (editing && existing === null) || problem?.status === 'not-found';

  const setField = (field: keyof VocabularyDraft, value: string) => {
    setDraft((current) => ({ ...current, [field]: value }));
    // Messages, and the offer to save anyway, only apply to the words they were shown for.
    if (field === 'hebrew' || field === 'english') setProblem(null);
  };

  const setForm = (name: FormName, form: WordForm | null) =>
    setForms((current) => ({ ...current, [name]: form }));
  const generation = useFormGeneration(draft, forms, setForm);
  const formField = (name: FormName) => ({
    hebrew: draft.hebrew,
    form: forms[name],
    onChange: (form: WordForm | null) => setForm(name, form),
    busy: generation.busyForm === name,
    disabled: generation.busyForm !== null || !/[\u05D0-\u05EA]/.test(draft.hebrew),
    onGenerate: () => generation.generate(name),
  });

  const translation = useDraftTranslation(draft, setField);
  const translateButton = (target: keyof VocabularyDraft) => (
    <TranslateButton
      label={
        target === 'hebrew' || target === 'exampleHebrew'
          ? 'Translate English to Hebrew'
          : 'Translate Hebrew to English'
      }
      busy={translation.busyField === target}
      disabled={translation.busyField !== null || !canTranslateInto(draft, target)}
      onPress={() => translation.translateInto(target)}
    />
  );

  const example = useExampleGeneration(draft, generatedExample, (fields, generated) => {
    for (const [field, value] of Object.entries(fields)) {
      setField(field as keyof VocabularyDraft, value);
    }
    if (generated) setGeneratedExample(generated);
  });

  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const save = (options?: SaveOptions) => {
    const result = editing
      ? repository.update(id, draft, { ...options, forms, generatedExample })
      : repository.create(draft, { ...options, forms, generatedExample });
    if (result.status === 'saved') {
      if (source === null) media.removeSource(result.entry.id);
      else if (!editing) media.setSource({ ...source, vocabularyId: result.entry.id });
      if (!editing) setQuery('');
      router.dismissTo(returnTo);
      return;
    }
    setProblem(result);
    if (result.status === 'duplicate') Keyboard.dismiss();
    scrollRef.current?.scrollTo({ y: 0 });
  };

  const confirmDelete = () => {
    if (!editing) return;
    Alert.alert('Delete this entry?', `${draft.hebrew}\n${draft.english}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          repository.remove(id);
          router.dismissTo(returnTo);
        },
      },
    ]);
  };

  const blankError = (side: 'hebrew' | 'english', message: string) =>
    problem?.status === 'invalid' && problem.blank.includes(side) ? message : undefined;

  return (
    <DialogScreen
      title={editing ? 'Edit word' : 'Add word'}
      closeLabel="Cancel"
      onClose={close}
      action={missing ? undefined : { label: 'Save', onPress: () => save() }}>
        {missing ? (
          <ThemedText style={styles.missing}>This entry no longer exists.</ThemedText>
        ) : (
          <ScrollView
            ref={scrollRef}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={dialogStyles.form}>
            {problem?.status === 'duplicate' && (
              <DuplicateNotice
                duplicate={problem.duplicate}
                onOpen={(entryId) => router.push({ pathname: '/entry', params: { ...returnParams, id: entryId } })}
                onSaveAnyway={() => save({ allowPartialDuplicate: true })}
              />
            )}
            {translation.error !== null && (
              <ThemedText themeColor="danger" accessibilityLiveRegion="polite">
                {translation.error}
              </ThemedText>
            )}
            <EntryField
              label="Hebrew"
              language="hebrew"
              value={draft.hebrew}
              onChangeText={(value) => setField('hebrew', value)}
              action={translateButton('hebrew')}
              error={blankError('hebrew', 'Enter the Hebrew word or phrase.')}
              autoFocus={!editing && draft.hebrew === ''}
            />
            <SpeechButton text={draft.hebrew} subject="word" />
            {source !== null && <OriginalSpeech heard={source} onRemove={() => setSource(null)} />}
            <EntryField
              label="English"
              language="english"
              value={draft.english}
              onChangeText={(value) => setField('english', value)}
              action={translateButton('english')}
              error={blankError('english', 'Enter the English translation.')}
              autoFocus={!editing && draft.hebrew !== ''}
            />
            {generation.error !== null && (
              <ThemedText themeColor="danger" accessibilityLiveRegion="polite">
                {generation.error}
              </ThemedText>
            )}
            <WordFormField
              label="Niqqud (optional)"
              language="hebrew"
              generateLabel="Generate niqqud"
              {...formField('niqqud')}
            />
            <WordFormField
              label="Pronunciation (optional)"
              language="english"
              generateLabel="Generate pronunciation"
              {...formField('phonetic')}
            />
            <EntryField
              label="Example sentence (optional)"
              language="hebrew"
              value={draft.exampleHebrew}
              onChangeText={(value) => setField('exampleHebrew', value)}
              action={
                <View style={styles.actions}>
                  <GenerateButton
                    busy={example.busy}
                    disabled={!example.canGenerate}
                    onGenerate={example.generate}
                    onCancel={example.cancel}
                  />
                  {translateButton('exampleHebrew')}
                </View>
              }
            />
            {example.busy && (
              <ThemedText
                type="small"
                themeColor="textSecondary"
                accessibilityLiveRegion="polite">
                Writing an example. This can take a while; tap the button again to stop.
              </ThemedText>
            )}
            {example.error !== null && (
              <ThemedText themeColor="danger" accessibilityLiveRegion="polite">
                {example.error}
              </ThemedText>
            )}
            {!example.busy && example.note !== null && (
              <ThemedText type="small" themeColor="textSecondary" accessibilityLiveRegion="polite">
                {example.note}
              </ThemedText>
            )}
            <SpeechButton text={draft.exampleHebrew} subject="example" />
            <EntryField
              label="Example translation (optional)"
              language="english"
              value={draft.exampleEnglish}
              onChangeText={(value) => setField('exampleEnglish', value)}
              action={translateButton('exampleEnglish')}
            />
            {existing !== null && (
              <>
                <AcceptedAnswers
                  vocabularyId={existing.id}
                  language="hebrew"
                  target={existing.hebrew}
                />
                <AcceptedAnswers
                  vocabularyId={existing.id}
                  language="english"
                  target={existing.english}
                />
              </>
            )}
            {existing !== null && <WordProgress vocabularyId={existing.id} />}
            {editing && (
              <Pressable
                accessibilityRole="button"
                onPress={confirmDelete}
                style={({ pressed }) => [dialogStyles.delete, pressed && dialogStyles.pressed]}>
                <ThemedText themeColor="danger" style={dialogStyles.label}>
                  Delete entry
                </ThemedText>
              </Pressable>
            )}
          </ScrollView>
        )}
    </DialogScreen>
  );
}

const styles = StyleSheet.create({
  actions: {
    gap: Spacing.two,
  },
  missing: {
    padding: Spacing.four,
    textAlign: 'center',
  },
});
