import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';

import { getAudioKey } from './assets';
import { PROBLEMS } from './problems';
import { useSpeech } from './speech-provider';
import { usePlayback } from './use-playback';

type Props = {
  /** Hebrew text. */
  text: string;
  /** What the text is, such as "word". */
  subject: string;
};

/** Plays the recording of a text. Without one, makes it, only when pressed. */
export function SpeechButton({ text, subject }: Props) {
  const { speech, shown } = useSpeech();
  const playback = usePlayback();
  const status = shown.getStatus(text);

  if (!/[\u05D0-\u05EA]/.test(text)) return null;

  const play = () => {
    const uri = speech.getUriOfText(text);
    if (uri !== null) playback.play(uri);
    else speech.discard(getAudioKey(text, speech.getVoice())); // Offers to make it again.
  };

  const remake = () => {
    speech.discard(getAudioKey(text, speech.getVoice()));
    speech.request(text);
  };

  return (
    <View style={styles.container}>
      {status.state === 'ready' ? (
        <Button
          label={playback.state === 'playing' ? 'Stop' : `Play ${subject}`}
          onPress={playback.state === 'playing' ? playback.stop : play}
        />
      ) : (
        <Button
          label={
            status.state === 'generating'
              ? 'Making the recording…'
              : status.state === 'none'
                ? `Make a recording of the ${subject}`
                : 'Try the recording again'
          }
          disabled={status.state === 'generating'}
          onPress={() => speech.request(text)}
        />
      )}
      {status.state === 'ready' && playback.state === 'failed' && (
        <>
          <ThemedText type="small" themeColor="danger" accessibilityLiveRegion="polite">
            The recording cannot be played.
          </ThemedText>
          <Button label="Make it again" onPress={remake} />
        </>
      )}
      {'problem' in status && (
        <ThemedText
          type="small"
          themeColor={status.state === 'failed' ? 'danger' : 'textSecondary'}
          accessibilityLiveRegion="polite">
          {PROBLEMS[status.problem]}
        </ThemedText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.two,
  },
});
