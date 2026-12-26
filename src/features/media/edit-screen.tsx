import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView } from 'react-native';

import { Button } from '@/components/button';
import { DialogScreen, dialogStyles } from '@/components/dialog-screen';
import { ThemedText } from '@/components/themed-text';

import { pickMedia } from './files';
import { cleanLink } from './link';
import { useMedia } from './media-provider';
import { isOrigin } from './open';
import { TextField } from './text-field';

/** The title and what opens for watching. Changing them does nothing else. */
export function MediaEditScreen({ id }: { id: string }) {
  const router = useRouter();
  const { repository, release } = useMedia();
  const [media] = useState(() => repository.get(id));
  const [title, setTitle] = useState(media?.title ?? '');
  const [origin, setOrigin] = useState(media?.origin ?? '');
  const [error, setError] = useState<string | null>(null);
  const close = () => (router.canGoBack() ? router.back() : router.replace('/videos'));

  const save = () => {
    if (!media) return;
    const text = origin.trim();
    const next = text === '' ? media.address : isOrigin(text) ? text : cleanLink(text);
    if (next !== null && !isOrigin(next)) return setError('This is not a link that can be opened.');
    if (text !== '' && next === null) return setError('This is not a link that can be opened.');
    repository.edit(id, { title, origin: next });
    if (media.origin !== null) release(media.origin);
    close();
  };

  const choose = async () => {
    try {
      const picked = await pickMedia();
      if (picked) setOrigin(picked.address);
      setError(null);
    } catch (problem) {
      console.error('Could not open the file picker', problem);
      setError('Could not open this file.');
    }
  };

  return (
    <DialogScreen
      title="Edit"
      closeLabel="Cancel"
      onClose={close}
      action={media && title.trim() !== '' ? { label: 'Save', onPress: save } : undefined}>
      <ScrollView contentContainerStyle={dialogStyles.form} keyboardShouldPersistTaps="handled">
        {media === null ? (
          <ThemedText>This video no longer exists.</ThemedText>
        ) : (
          <>
            <TextField label="Title" value={title} onChangeText={setTitle} />
            <TextField label="Origin" value={origin} onChangeText={setOrigin} link />
            <ThemedText type="small" themeColor="textSecondary">
              This is what opens when you tap “Open”: a link, or a file on this phone. The text and the
              picture stay as they are.
              {media.address !== null && ' Leave it empty to use where the video was added from.'}
            </ThemedText>
            {error !== null && (
              <ThemedText themeColor="danger" accessibilityLiveRegion="polite">
                {error}
              </ThemedText>
            )}
            <Button label="Choose a file" onPress={choose} />
          </>
        )}
      </ScrollView>
    </DialogScreen>
  );
}
