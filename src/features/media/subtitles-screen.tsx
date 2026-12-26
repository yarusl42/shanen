import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Choice } from '@/components/choice';
import { DialogScreen, dialogStyles } from '@/components/dialog-screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { directionOf } from '@/features/reader/model';
import { useTheme } from '@/hooks/use-theme';

import { pickSubtitles } from './files';
import { readSubtitleFile, readSubtitleLink, readYouTubeText, SubtitleError, type FoundText } from './find-text';
import { cleanLink } from './link';
import { useMedia } from './media-provider';
import type { Language } from './repository';
import { formatTime } from './segments';
import { TextField } from './text-field';
import { getTextSource, hasTimes, SOURCE_LABELS } from './text-source';
import { getYouTubeId } from './youtube';

type Step = { name: 'choose'; error?: string } | { name: 'busy' } | { name: 'preview'; found: FoundText };

const PREVIEW = 6;

/** Gives a video its text: from a file, a link, or YouTube. */
export function SubtitlesScreen({ id }: { id: string }) {
  const router = useRouter();
  const theme = useTheme();
  const { repository } = useMedia();
  const [media] = useState(() => repository.get(id));
  const [step, setStep] = useState<Step>({ name: 'choose' });
  const [link, setLink] = useState('');
  const [language, setLanguage] = useState<Language>(media?.language ?? 'he');
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/videos'));
  const ownVideo = media?.address ? getYouTubeId(media.address) : null;
  const linkedVideo = getYouTubeId(cleanLink(link) ?? '');

  const find = async (work: () => Promise<FoundText | null>) => {
    setStep({ name: 'busy' });
    let next: Step = { name: 'choose' };
    try {
      const found = await work();
      if (found) next = { name: 'preview', found };
    } catch (error) {
      if (!(error instanceof SubtitleError)) console.error('Could not read subtitles', error);
      next = {
        name: 'choose',
        error: error instanceof SubtitleError ? error.message : 'These subtitles could not be read.',
      };
    }
    if (!closed.current) setStep(next);
  };

  const chooseFile = () =>
    find(async () => {
      const bytes = await pickSubtitles();
      return bytes && readSubtitleFile(bytes);
    });

  const useLink = () =>
    find(async () => {
      const address = cleanLink(link);
      if (address === null) throw new SubtitleError('This is not a link.');
      return linkedVideo ? readYouTubeText(linkedVideo, language) : readSubtitleLink(address);
    });

  const save = ({ segments, model }: FoundText) => {
    const run = () => {
      try {
        repository.setText(id, segments, model, language);
        close();
      } catch (error) {
        console.error('Could not save subtitles', error);
        setStep({ name: 'choose', error: 'These subtitles could not be saved.' });
      }
    };
    if (repository.segments(id).length === 0) return run();
    const changes = repository.countChanges(id);
    Alert.alert(
      'Replace the text?',
      `The present one is removed${changes > 0 ? `, with your corrections and added niqqud (${changes})` : ''}. Words you saved stay.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Replace', style: 'destructive', onPress: run },
      ]
    );
  };

  if (media === null) {
    return (
      <DialogScreen title="Subtitles" closeLabel="Close" onClose={close}>
        <ThemedText style={dialogStyles.form}>This video no longer exists.</ThemedText>
      </DialogScreen>
    );
  }
  return (
    <DialogScreen title="Subtitles" closeLabel="Cancel" onClose={close}>
      <ScrollView contentContainerStyle={dialogStyles.form} keyboardShouldPersistTaps="handled">
        {step.name === 'choose' && (
          <>
            <ThemedText>The subtitles become the text of “{media.title}”, which you can read here.</ThemedText>
            {step.error !== undefined && (
              <ThemedText themeColor="danger" accessibilityLiveRegion="polite">
                {step.error}
              </ThemedText>
            )}
            <Button label="Choose a file" primary onPress={chooseFile} />
            <ThemedText type="small" themeColor="textSecondary">
              SRT, WebVTT or plain text. A transcript copied from YouTube works too.
            </ThemedText>
            <TextField label="Link to subtitles" value={link} onChangeText={setLink} link onSubmit={useLink} />
            <Button label="Use the link" disabled={link.trim() === ''} onPress={useLink} />
            {(ownVideo !== null || linkedVideo !== null) && (
              <>
                <ThemedText type="smallBold">Language on YouTube</ThemedText>
                <View accessibilityRole="radiogroup" style={styles.choices}>
                  <Choice role="radio" label="Hebrew" selected={language === 'he'} onPress={() => setLanguage('he')} />
                  <Choice role="radio" label="English" selected={language === 'en'} onPress={() => setLanguage('en')} />
                </View>
              </>
            )}
            {ownVideo !== null && (
              <Button label="Get from YouTube" onPress={() => find(() => readYouTubeText(ownVideo, language))} />
            )}
          </>
        )}
        {step.name === 'busy' && (
          <View style={styles.busy}>
            <ActivityIndicator size="large" />
            <ThemedText accessibilityLiveRegion="polite">Getting the subtitles…</ThemedText>
          </View>
        )}
        {step.name === 'preview' && (
          <>
            <ThemedText type="smallBold">{describe(step.found)}</ThemedText>
            <View style={[styles.preview, { backgroundColor: theme.backgroundElement }]}>
              {step.found.segments.slice(0, PREVIEW).map(({ start, text }) => (
                <ThemedText key={start} style={directionOf(text) === 'rtl' && styles.rtl}>
                  {text}
                </ThemedText>
              ))}
            </View>
            <Button label="Use these subtitles" primary onPress={() => save(step.found)} />
            <Button label="Choose others" onPress={() => setStep({ name: 'choose' })} />
          </>
        )}
      </ScrollView>
    </DialogScreen>
  );
}

function describe({ segments, model }: FoundText): string {
  const source = getTextSource({ status: 'done', model });
  const label = source === 'youtube-generated' ? `${SOURCE_LABELS[source]}, expect mistakes. ` : '';
  const count = segments.length === 1 ? '1 part' : `${segments.length} parts`;
  return `${label}${count}${hasTimes({ model }) ? `, up to ${formatTime(segments[segments.length - 1].end)}` : ', without times'}.`;
}

const styles = StyleSheet.create({
  choices: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  busy: {
    alignItems: 'center',
    gap: Spacing.three,
    paddingTop: Spacing.six,
  },
  preview: {
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Spacing.three,
  },
  rtl: {
    writingDirection: 'rtl',
    textAlign: 'right',
  },
});
