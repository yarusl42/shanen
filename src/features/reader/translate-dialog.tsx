import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useExamples } from '@/features/examples/example-provider';
import { MAX_WORD_LENGTH } from '@/features/examples/prompt';
import { ExampleError } from '@/features/examples/service';
import { writeExample } from '@/features/examples/write-example';
import { TranslationError } from '@/features/translation/service';
import { useTranslation } from '@/features/translation/translation-provider';
import { HebrewText } from '@/features/vocabulary/hebrew-text';

import { ReaderDialog } from './reader-dialog';

type Props = {
  text: string;
  language: 'hebrew' | 'english';
  /** The sentence the text is from. It tells the model which meaning is wanted. */
  context: string;
  onClose: () => void;
};

/** Longer selections are not worth waiting for. */
const MAX_LENGTH = 3000;

type Problem = 'setup' | 'failed' | 'too-long';
type Translation = { state: 'busy' } | { state: 'done'; text: string } | { state: Problem };
type Example =
  | { state: 'none' | 'busy' | 'setup' | 'setup-translation' }
  | { state: 'failed'; message: string }
  | { state: 'done'; sentence: string; translation: string; usesWord: boolean };

/** The translation of a selection, and on request an example. Nothing is saved. */
export function TranslateDialog({ text, language, context, onClose }: Props) {
  const router = useRouter();
  const { service: translator } = useTranslation();
  const { service: examples } = useExamples();
  const [translation, setTranslation] = useState<Translation>({
    state: text.length > MAX_LENGTH ? 'too-long' : 'busy',
  });
  const [example, setExample] = useState<Example>({ state: 'none' });
  const [attempt, setAttempt] = useState(0);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  useEffect(() => {
    if (text.length > MAX_LENGTH) return;
    const controller = new AbortController();
    const [source, target] = language === 'hebrew' ? (['he', 'en'] as const) : (['en', 'he'] as const);
    translator.translate(text, source, target, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) setTranslation({ state: 'done', text: result });
      },
      (error) => {
        if (controller.signal.aborted) return;
        const setup = error instanceof TranslationError && error.code !== 'failed';
        setTranslation({ state: setup ? 'setup' : 'failed' });
      }
    );
    return () => controller.abort();
  }, [translator, text, language, attempt]);

  const retry = () => {
    setTranslation({ state: 'busy' });
    setAttempt((current) => current + 1);
  };

  const generate = async () => {
    if (running.current) return;
    const controller = new AbortController();
    running.current = controller;
    setExample({ state: 'busy' });
    const meaning = translation.state === 'done' ? translation.text : '';
    const word = language === 'hebrew' ? { hebrew: text, english: meaning } : { hebrew: meaning, english: text };
    try {
      const written = await writeExample(
        word,
        examples,
        translator,
        controller.signal,
        language === 'hebrew' && context !== text ? context : undefined
      );
      if (controller.signal.aborted) return;
      setExample({
        state: 'done',
        sentence: written.sentence,
        translation: written.fields.exampleEnglish ?? '',
        usesWord: written.usesWord,
      });
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof TranslationError && error.code !== 'failed') {
        setExample({ state: 'setup-translation' });
      } else if (
        error instanceof ExampleError &&
        (error.code === 'model-missing' || error.code === 'unsupported')
      ) {
        setExample({ state: 'setup' });
      } else {
        setExample({
          state: 'failed',
          message:
            error instanceof ExampleError && error.code === 'no-sentence'
              ? 'No usable sentence came out. Try again.'
              : error instanceof ExampleError && error.code === 'busy'
                ? 'A transcript is being made, which needs the memory. Try again when it is done.'
                : 'Could not generate an example. Try again.',
        });
      }
    } finally {
      if (running.current === controller) running.current = null;
    }
  };

  const stop = () => {
    running.current?.abort();
    running.current = null;
    setExample({ state: 'none' });
  };

  const show = (value: string, hebrew: boolean) =>
    hebrew ? (
      <HebrewText style={styles.text}>{value}</HebrewText>
    ) : (
      <ThemedText style={styles.text}>{value}</ThemedText>
    );

  return (
    <ReaderDialog title="Translation" onClose={onClose}>
      {show(text.length > MAX_LENGTH ? `${text.slice(0, 200)}…` : text, language === 'hebrew')}
      <View accessibilityLiveRegion="polite" style={styles.section}>
        {translation.state === 'busy' && <ActivityIndicator accessibilityLabel="Translating" />}
        {translation.state === 'done' && (
          <View style={styles.result}>{show(translation.text, language === 'english')}</View>
        )}
        {translation.state === 'too-long' && (
          <ThemedText themeColor="danger">
            This is too long to translate at once. Select a shorter part.
          </ThemedText>
        )}
        {translation.state === 'failed' && (
          <>
            <ThemedText themeColor="danger">Could not translate this.</ThemedText>
            <Button label="Try again" onPress={retry} />
          </>
        )}
        {translation.state === 'setup' && (
          <>
            <ThemedText themeColor="danger">
              The translation models are not on this phone yet.
            </ThemedText>
            <Button label="Set up translation" onPress={() => router.push('/translation')} />
            <Button label="Try again" onPress={retry} />
          </>
        )}
      </View>

      {example.state === 'done' && (
        <View accessibilityLiveRegion="polite" style={styles.section}>
          <ThemedText type="smallBold">Example</ThemedText>
          {show(example.sentence, true)}
          {example.translation !== '' && show(example.translation, false)}
          <ThemedText type="small" themeColor="textSecondary">
            {example.usesWord
              ? 'Generated. The meaning or grammar can be wrong.'
              : 'Generated, but the word may be missing or replaced by another.'}
          </ThemedText>
        </View>
      )}
      {example.state === 'failed' && <ThemedText themeColor="danger">{example.message}</ThemedText>}
      {example.state === 'setup' && (
        <>
          <ThemedText themeColor="danger">The model for examples is not on this phone yet.</ThemedText>
          <Button label="Set up examples" onPress={() => router.push('/examples')} />
        </>
      )}
      {example.state === 'setup-translation' && (
        <ThemedText themeColor="danger">
          An example for English text needs the translation models first.
        </ThemedText>
      )}
      {example.state === 'busy' ? (
        <>
          <View style={styles.busy}>
            <ActivityIndicator />
            <ThemedText type="small" themeColor="textSecondary" accessibilityLiveRegion="polite">
              Writing an example. This can take a while.
            </ThemedText>
          </View>
          <Button label="Stop" onPress={stop} />
        </>
      ) : (
        <Button
          label={example.state === 'done' ? 'Generate another example' : 'Generate example'}
          disabled={text.length > MAX_WORD_LENGTH || translation.state === 'busy'}
          onPress={generate}
        />
      )}
      {text.length > MAX_WORD_LENGTH && (
        <ThemedText type="small" themeColor="textSecondary">
          Examples are for words and short phrases.
        </ThemedText>
      )}
    </ReaderDialog>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.two,
  },
  result: {
    paddingTop: Spacing.one,
  },
  text: {
    fontSize: 18,
    lineHeight: 28,
  },
  busy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
});
