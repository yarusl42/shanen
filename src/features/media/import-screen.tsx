import { randomUUID } from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { Button } from '@/components/button';
import { Choice } from '@/components/choice';
import { DialogScreen, dialogStyles } from '@/components/dialog-screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useDictionaries } from '@/features/dictionaries/dictionary-provider';
import { directionOf } from '@/features/reader/model';
import { useTheme } from '@/hooks/use-theme';

import { freeSpace, mediaPath, mediaSize, pickMedia, removeFolder } from './files';
import { formatSize } from './labels';
import { useMedia } from './media-provider';
import { nativeMedia, type MediaInfo } from './native';
import { formatTime } from './plan';
import type { Language } from './repository';

const SPARE_BYTES = 100_000_000;

type Imported = { id: string; fileName: string; bytes: number; info: MediaInfo };
type Step = { name: 'choose'; error?: string } | { name: 'copying'; size: number } | ({ name: 'confirm' } & Imported);

/** A problem with the file. The message is shown to the user. */
class MediaImportError extends Error {}

/** Copies a video or recording into the app: choose, confirm. */
export function MediaImportScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { active } = useDictionaries();
  const { repository } = useMedia();
  const [dictionary] = useState(active);
  const [step, setStep] = useState<Step>({ name: 'choose' });
  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState<Language>('he');
  /** The copy that is not a part of the library yet. */
  const pending = useRef<string | null>(null);

  const discard = () => {
    const id = pending.current;
    pending.current = null;
    if (id === null) return;
    try {
      removeFolder(id);
    } catch (error) {
      console.warn('Could not remove the copy', error); // The next start of the app tries again.
    }
  };
  useEffect(() => discard, []);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/media'));

  const choose = async () => {
    const id = randomUUID();
    try {
      const picked = await pickMedia();
      if (picked === null) return;
      if (!nativeMedia) throw new MediaImportError('Videos cannot be opened in this build of the app.');
      if (picked.size + SPARE_BYTES > freeSpace()) {
        throw new MediaImportError(
          `There is not enough free storage. This file takes ${formatSize(picked.size)}.`
        );
      }
      pending.current = id;
      setStep({ name: 'copying', size: picked.size });
      await picked.saveAs(id);
      if (pending.current !== id) return removeFolder(id); // Closed while it was being copied.
      const info = await nativeMedia.probe(mediaPath(id)).catch(() => {
        throw new MediaImportError('This file is not a video or recording that this phone can read.');
      });
      if (pending.current !== id) return;
      if (!info.hasAudio) throw new MediaImportError('This file has no sound, so there is nothing to write down.');
      setTitle(picked.name.replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/_+/g, ' '));
      setStep({ name: 'confirm', id, fileName: picked.name, bytes: mediaSize(id), info });
    } catch (error) {
      if (pending.current !== null && pending.current !== id) return;
      if (!(error instanceof MediaImportError)) console.error('Could not import the file', error);
      discard();
      setStep({
        name: 'choose',
        error:
          error instanceof MediaImportError
            ? error.message
            : 'Could not copy this file. Check that there is enough free storage.',
      });
    }
  };

  const confirm = ({ id, fileName, bytes, info }: Imported) => {
    repository.add({
      id,
      dictionaryId: dictionary.id,
      title,
      kind: info.hasVideo ? 'video' : 'audio',
      fileName,
      bytes,
      durationMs: Math.round(info.durationMs),
      language,
    });
    pending.current = null; // Now it is in the library, so the copy stays.
    router.dismissTo('/media');
    router.push({ pathname: '/watch', params: { id } });
  };

  return (
    <DialogScreen title="Import a video or recording" closeLabel="Cancel" onClose={close}>
      <ScrollView contentContainerStyle={dialogStyles.form} keyboardShouldPersistTaps="handled">
        {step.name === 'choose' && (
          <>
            <ThemedText>
              Choose a video or audio file from this phone. It will be added to “{dictionary.name}”.
            </ThemedText>
            <ThemedText themeColor="textSecondary">
              The app keeps its own copy, which takes as much storage again. The original file is not
              changed.
            </ThemedText>
            {step.error !== undefined && (
              <ThemedText themeColor="danger" accessibilityLiveRegion="polite">
                {step.error} Nothing was added.
              </ThemedText>
            )}
            <Button label="Choose file" primary onPress={choose} />
          </>
        )}
        {step.name === 'copying' && (
          <View style={styles.busy}>
            <ActivityIndicator size="large" />
            <ThemedText accessibilityLiveRegion="polite">
              Copying the file{step.size > 0 && ` (${formatSize(step.size)})`}…
            </ThemedText>
          </View>
        )}
        {step.name === 'confirm' && (
          <>
            <ThemedText type="smallBold">Title</ThemedText>
            <TextInput
              accessibilityLabel="Title"
              value={title}
              onChangeText={setTitle}
              maxLength={200}
              style={[
                styles.input,
                { color: theme.text, backgroundColor: theme.backgroundElement },
                directionOf(title) === 'rtl' && styles.rtl,
              ]}
            />
            <ThemedText>
              {step.info.hasVideo ? 'Video' : 'Audio'}, {formatTime(step.info.durationMs)} long. The copy
              takes {formatSize(step.bytes)}.
            </ThemedText>
            <ThemedText type="smallBold">What is spoken in it?</ThemedText>
            <View accessibilityRole="radiogroup" style={styles.choices}>
              <Choice role="radio" label="Hebrew" selected={language === 'he'} onPress={() => setLanguage('he')} />
              <Choice role="radio" label="English" selected={language === 'en'} onPress={() => setLanguage('en')} />
            </View>
            <Button label="Import" primary disabled={title.trim() === ''} onPress={() => confirm(step)} />
          </>
        )}
      </ScrollView>
    </DialogScreen>
  );
}

const styles = StyleSheet.create({
  busy: {
    alignItems: 'center',
    gap: Spacing.three,
    paddingTop: Spacing.six,
  },
  input: {
    minHeight: 48,
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    fontSize: 16,
  },
  choices: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  rtl: {
    writingDirection: 'rtl',
    textAlign: 'right',
  },
});
