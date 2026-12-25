import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useDatabase } from '@/db/database-provider';
import { getSetting } from '@/db/settings';
import { useSpeech } from '@/features/speech/speech-provider';
import { usePlayback } from '@/features/speech/use-playback';

import type { AudioPrompt } from './repository';

type Props = {
  audio: AudioPrompt;
  /** Takes the word out of the session. Without it there is no such button. */
  onLeaveOut?: () => void;
};

/**
 * Plays the question. It never shows or reads out what is said. Mounted anew for every attempt,
 * and leaving it stops the sound.
 */
export function Listening({ audio, onLeaveOut }: Props) {
  const db = useDatabase();
  const { speech } = useSpeech();
  const { state, play, stop, fail } = usePlayback();
  const [autoPlay] = useState(() => getSetting(db, 'listeningAutoPlay') !== 'false');

  const start = () => {
    const uri = speech.getUri(audio.key);
    if (uri === null) fail();
    else play(uri);
  };

  useEffect(() => {
    if (!autoPlay) return;
    const uri = speech.getUri(audio.key);
    if (uri === null) fail();
    else play(uri);
  }, [autoPlay, speech, audio.key, play, fail]);

  return (
    <View style={styles.container}>
      <Button
        label={state === 'playing' ? 'Stop' : 'Play recording'}
        onPress={state === 'playing' ? stop : start}
      />
      {state === 'failed' && (
        <>
          <ThemedText
            themeColor="danger"
            accessibilityLiveRegion="polite"
            style={styles.centered}>
            This recording cannot be played.
          </ThemedText>
          {onLeaveOut && (
            <Button
              label="Leave this word out"
              onPress={() => {
                // The next session then offers to make the recording again.
                speech.discard(audio.key);
                onLeaveOut();
              }}
            />
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.two,
  },
  centered: {
    textAlign: 'center',
  },
});
