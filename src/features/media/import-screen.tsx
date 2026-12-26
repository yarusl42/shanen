import { randomUUID } from 'expo-crypto';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Choice } from '@/components/choice';
import { DialogScreen, dialogStyles } from '@/components/dialog-screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useDictionaries } from '@/features/dictionaries/dictionary-provider';

import { pickMedia, removeFolder, saveThumbnail, thumbnailUri } from './files';
import { findYouTubeText, NO_CONNECTION, REFUSED, type FoundText } from './find-text';
import { LANGUAGE_NAMES } from './labels';
import { cleanLink, readPage } from './link';
import { useMedia } from './media-provider';
import { nativeMedia } from './native';
import type { Language, NewMedia } from './repository';
import { formatTime } from './segments';
import { TextField } from './text-field';
import {
  chooseSubtitles,
  getYouTubeAddress,
  getYouTubeId,
  getYouTubeThumbnail,
  guessLanguage,
  readYouTubeTitle,
  readYouTubeVideo,
  YouTubeError,
  type YouTubeVideo,
} from './youtube';

type Found = Omit<NewMedia, 'dictionaryId' | 'title' | 'language'> & {
  title: string;
  /** YouTube did not say anything about its subtitles. */
  refused: boolean;
  youTube: YouTubeVideo | null;
};
type Step = { name: 'choose'; error?: string } | { name: 'busy'; label: string } | { name: 'confirm'; found: Found };

/** The message is shown to the user. */
class MediaImportError extends Error {}

const codeOf = (error: unknown) => (error as { code?: string } | null)?.code;
const titleOf = (fileName: string) => fileName.replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/_+/g, ' ');

function nameOf(address: string): string {
  const path = address.replace(/[?#].*$/, '').replace(/\/+$/, '');
  try {
    return decodeURIComponent(path.slice(path.lastIndexOf('/') + 1));
  } catch {
    return path.slice(path.lastIndexOf('/') + 1);
  }
}

async function findYouTube(id: string, videoId: string): Promise<Found> {
  let title;
  let video: YouTubeVideo | null = null;
  try {
    try {
      video = await readYouTubeVideo(videoId);
      title = video.title;
    } catch (error) {
      if (!(error instanceof YouTubeError) || error.problem !== 'refused') throw error;
      title = await readYouTubeTitle(videoId);
    }
  } catch (error) {
    if (!(error instanceof YouTubeError)) throw error;
    throw new MediaImportError(
      error.problem === 'offline'
        ? NO_CONNECTION
        : 'YouTube does not show this video without an account, or it does not exist.'
    );
  }
  return {
    id,
    title,
    kind: 'video',
    address: getYouTubeAddress(videoId),
    fileName: title,
    bytes: 0,
    durationMs: video?.durationMs ?? 0,
    thumbnail: await saveThumbnail(id, { image: getYouTubeThumbnail(videoId) }),
    refused: video === null,
    youTube: video,
  };
}

async function findFile(id: string, address: string, fileName: string, bytes: number): Promise<Found> {
  if (!nativeMedia) throw new MediaImportError('Videos cannot be read in this build of the app.');
  const info = await nativeMedia.probe(address).catch((error) => {
    console.warn('Could not read a video', codeOf(error));
    throw new MediaImportError(
      address.startsWith('https:')
        ? 'There is no video or recording at this address that this phone can read.'
        : 'This file is not a video or recording that this phone can read.'
    );
  });
  if (!info.hasAudio && !info.hasVideo) throw new MediaImportError('This is not a video or recording.');
  return {
    id,
    title: titleOf(fileName) || fileName,
    kind: info.hasVideo ? 'video' : 'audio',
    address,
    fileName,
    bytes,
    durationMs: Math.round(info.durationMs),
    thumbnail: await saveThumbnail(id, { video: address }),
    refused: false,
    youTube: null,
  };
}

async function findLink(id: string, text: string): Promise<Found> {
  const link = cleanLink(text);
  if (link === null) throw new MediaImportError('This is not a link.');
  const videoId = getYouTubeId(link);
  if (videoId !== null) return findYouTube(id, videoId);
  // Android does not let apps read without encryption.
  const address = link.replace(/^http:/i, 'https:').replace(/^https:/i, 'https:');
  let page;
  try {
    page = await readPage(address);
  } catch {
    throw new MediaImportError(NO_CONNECTION);
  }
  if (page === null) return findFile(id, address, nameOf(address) || address, 0);
  return {
    id,
    title: page.title ?? address.replace(/^https:\/\//, ''),
    kind: 'video',
    address: link,
    fileName: address,
    bytes: 0,
    durationMs: 0,
    thumbnail: page.image && (await saveThumbnail(id, { image: page.image })),
    refused: false,
    youTube: null,
  };
}

/** Adds a video from this phone, a link or YouTube. The video itself stays where it is. */
export function MediaImportScreen() {
  const router = useRouter();
  const { active } = useDictionaries();
  const { repository, release } = useMedia();
  const [dictionary] = useState(active);
  const [step, setStep] = useState<Step>({ name: 'choose' });
  const [link, setLink] = useState('');
  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState<Language>('he');
  /** What is not a part of the library yet: the folder of its thumbnail, and the chosen file. */
  const pending = useRef<{ id: string; file?: string } | null>(null);

  const discard = () => {
    const current = pending.current;
    pending.current = null;
    if (current === null) return;
    if (current.file) release(current.file);
    try {
      removeFolder(current.id);
    } catch (error) {
      console.warn('Could not remove the files', error); // The next start of the app tries again.
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => discard, []);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/videos'));

  const find = async (current: { id: string; file?: string }, work: () => Promise<Found>) => {
    pending.current = current;
    setStep({ name: 'busy', label: 'Looking at the video…' });
    try {
      const found = await work();
      if (pending.current !== current) return removeFolder(current.id); // Closed in the meantime.
      setTitle(found.title);
      setLanguage(found.youTube ? guessLanguage(found.youTube.subtitles) : 'he');
      setStep({ name: 'confirm', found });
    } catch (error) {
      if (pending.current !== current) return;
      if (!(error instanceof MediaImportError)) console.error('Could not add a video', error);
      discard();
      setStep({
        name: 'choose',
        error: error instanceof MediaImportError ? error.message : 'This video could not be added.',
      });
    }
  };

  const chooseFile = async () => {
    let picked;
    try {
      picked = await pickMedia();
    } catch (error) {
      console.error('Could not open the file picker', error);
      return setStep({ name: 'choose', error: 'Could not open this file.' });
    }
    if (picked === null) return;
    const { address, name, size } = picked;
    const id = randomUUID();
    await find({ id, file: address }, () => findFile(id, address, name, size));
  };

  const addLink = () => {
    const id = randomUUID();
    return find({ id }, () => findLink(id, link));
  };

  const confirm = async ({ refused, youTube, ...found }: Found) => {
    const current = pending.current;
    if (current === null) return;
    let text: FoundText | null = null;
    if (youTube && chooseSubtitles(youTube.subtitles, language)) {
      setStep({ name: 'busy', label: 'Getting the subtitles…' });
      try {
        text = await findYouTubeText(youTube, language);
      } catch (error) {
        console.warn('Could not read the subtitles', error); // The library offers it again.
      }
      if (pending.current !== current) return;
    }
    try {
      repository.add({ ...found, dictionaryId: dictionary.id, title, language });
      pending.current = null; // Now it is in the library.
      if (text) repository.setText(found.id, text.segments, text.model, language);
      router.dismissTo('/videos');
    } catch (error) {
      console.error('Could not save a video', error);
      discard();
      setStep({ name: 'choose', error: 'This video could not be saved.' });
    }
  };

  return (
    <DialogScreen title="Add a video" closeLabel="Cancel" onClose={close}>
      <ScrollView contentContainerStyle={dialogStyles.form} keyboardShouldPersistTaps="handled">
        {step.name === 'choose' && (
          <>
            <ThemedText>
              Add a video or recording to “{dictionary.name}”. It stays where it is: the app only keeps
              its text and a small picture.
            </ThemedText>
            {step.error !== undefined && (
              <ThemedText themeColor="danger" accessibilityLiveRegion="polite">
                {step.error} Nothing was added.
              </ThemedText>
            )}
            <TextField label="YouTube or another link" value={link} onChangeText={setLink} link onSubmit={addLink} />
            <Button label="Add link" primary disabled={link.trim() === ''} onPress={addLink} />
            <Button label="Choose a file on this phone" onPress={chooseFile} />
          </>
        )}
        {step.name === 'busy' && (
          <View style={styles.busy}>
            <ActivityIndicator size="large" />
            <ThemedText accessibilityLiveRegion="polite">{step.label}</ThemedText>
          </View>
        )}
        {step.name === 'confirm' && (
          <>
            {step.found.thumbnail !== null && (
              <Image
                source={{ uri: thumbnailUri(step.found.id, step.found.thumbnail) }}
                contentFit="cover"
                accessible={false}
                style={styles.picture}
              />
            )}
            <TextField label="Title" value={title} onChangeText={setTitle} />
            {step.found.durationMs > 0 && (
              <ThemedText>
                {step.found.kind === 'video' ? 'Video' : 'Audio'}, {formatTime(step.found.durationMs)} long.
              </ThemedText>
            )}
            <ThemedText type="smallBold">What is spoken in it?</ThemedText>
            <View accessibilityRole="radiogroup" style={styles.choices}>
              <Choice role="radio" label="Hebrew" selected={language === 'he'} onPress={() => setLanguage('he')} />
              <Choice role="radio" label="English" selected={language === 'en'} onPress={() => setLanguage('en')} />
            </View>
            <ThemedText themeColor="textSecondary" accessibilityLiveRegion="polite">
              {describeText(step.found, language)}
            </ThemedText>
            <Button label="Add" primary disabled={title.trim() === ''} onPress={() => confirm(step.found)} />
          </>
        )}
      </ScrollView>
    </DialogScreen>
  );
}

/** Where the text will come from. */
function describeText({ youTube, refused }: Found, language: Language): string {
  if (refused) return REFUSED;
  const track = youTube && chooseSubtitles(youTube.subtitles, language);
  if (!track) {
    return `${
      youTube ? `This video has no ${LANGUAGE_NAMES[language]} subtitles. ` : ''
    }You can add subtitles from a file or link afterwards.`;
  }
  return track.automatic
    ? `YouTube’s automatic ${LANGUAGE_NAMES[language]} subtitles become the text. Expect mistakes.`
    : `The ${LANGUAGE_NAMES[language]} subtitles of the video become the text.`;
}

const styles = StyleSheet.create({
  busy: {
    alignItems: 'center',
    gap: Spacing.three,
    paddingTop: Spacing.six,
  },
  picture: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: Spacing.two,
  },
  choices: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
});
