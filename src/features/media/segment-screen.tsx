import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, TextInput } from 'react-native';

import { Button } from '@/components/button';
import { DialogScreen, dialogStyles } from '@/components/dialog-screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { directionOf } from '@/features/reader/model';
import { HebrewText } from '@/features/vocabulary/hebrew-text';
import { useTheme } from '@/hooks/use-theme';

import { useMedia } from './media-provider';
import { formatTime } from './plan';

/** Corrects the text of one part of a transcript. Its time stays the same. */
export function SegmentScreen({ mediaId, id }: { mediaId: string; id: string }) {
  const router = useRouter();
  const theme = useTheme();
  const { repository } = useMedia();
  const [segment] = useState(() => repository.segments(mediaId).find((candidate) => candidate.id === id));
  const [text, setText] = useState(segment?.text ?? '');
  const close = () => (router.canGoBack() ? router.back() : router.replace('/media'));

  const save = () => {
    repository.correct(mediaId, id, text);
    close();
  };

  return (
    <DialogScreen
      title="Correct the transcript"
      closeLabel="Cancel"
      onClose={close}
      action={segment ? { label: 'Save', onPress: save } : undefined}>
      <ScrollView contentContainerStyle={dialogStyles.form} keyboardShouldPersistTaps="handled">
        {segment === undefined ? (
          <ThemedText>This part no longer exists.</ThemedText>
        ) : (
          <>
            <ThemedText themeColor="textSecondary">
              {formatTime(segment.startMs)} to {formatTime(segment.endMs)}
            </ThemedText>
            <TextInput
              accessibilityLabel="Text"
              value={text}
              onChangeText={setText}
              multiline
              autoFocus
              maxLength={2000}
              style={[
                styles.input,
                { color: theme.text, backgroundColor: theme.backgroundElement },
                directionOf(text, 'rtl') === 'rtl' && styles.rtl,
              ]}
            />
            {text.trim() === '' && (
              <ThemedText type="small" themeColor="textSecondary">
                Without any text, this part is removed from the transcript.
              </ThemedText>
            )}
            {segment.recognized !== null && (
              <>
                <ThemedText type="smallBold">What the app heard</ThemedText>
                {directionOf(segment.recognized, 'rtl') === 'rtl' ? (
                  <HebrewText>{segment.recognized}</HebrewText>
                ) : (
                  <ThemedText>{segment.recognized}</ThemedText>
                )}
                <Button label="Use this text again" onPress={() => setText(segment.recognized ?? '')} />
              </>
            )}
          </>
        )}
      </ScrollView>
    </DialogScreen>
  );
}

const styles = StyleSheet.create({
  input: {
    minHeight: 120,
    borderRadius: Spacing.two,
    padding: Spacing.three,
    fontSize: 18,
    lineHeight: 28,
    textAlignVertical: 'top',
  },
  rtl: {
    writingDirection: 'rtl',
    textAlign: 'right',
  },
});
