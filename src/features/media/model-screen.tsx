import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { Button } from '@/components/button';
import { DialogScreen, dialogStyles } from '@/components/dialog-screen';
import { ProgressBar } from '@/components/progress-bar';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { DownloadProblem } from '@/features/examples/service';

import { formatSize } from './labels';
import { useMedia } from './media-provider';
import { DOWNLOAD_BYTES } from './model-file';

const SIZE = formatSize(DOWNLOAD_BYTES);

const PROBLEMS: Record<DownloadProblem, string> = {
  offline: 'There is no connection. Android also stops the download when you leave the app. It continues where it was.',
  'wifi-required': 'Connect to Wi-Fi, or allow downloading over mobile data.',
  'no-space': `There is not enough free storage. The models need ${SIZE}.`,
  corrupt: 'The downloaded file was damaged and has been removed. Try again.',
  failed: 'The download stopped. Try again to continue where it left off.',
};

/** Status, download and removal of the model that writes transcripts. */
export function TranscriptionModelScreen() {
  const router = useRouter();
  const { model, modelState: state, wifiOnly, setWifiOnly, service } = useMedia();
  const percent = Math.floor(state.progress * 100);

  useEffect(() => {
    model.refresh();
  }, [model]);

  const confirmDelete = () => {
    if (service.isRunning()) {
      return Alert.alert('A transcript is being made', 'Stop it or wait until it is done.');
    }
    Alert.alert('Delete the models?', `This frees ${SIZE}. Your transcripts stay.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => model.remove() },
    ]);
  };

  return (
    <DialogScreen
      title="Transcripts"
      closeLabel="Close"
      onClose={() => (router.canGoBack() ? router.back() : router.replace('/'))}>
      <ScrollView contentContainerStyle={dialogStyles.form}>
        {state.model === 'unsupported' ? (
          <ThemedText>
            Transcripts cannot be made in this build of the app. If you opened it in Expo Go, open the
            installed app instead.
          </ThemedText>
        ) : (
          <>
            <ThemedText>
              The app can write down what is said in a video or recording, on this phone. This needs
              speech models, a one-time download of {SIZE}. After that it works offline, and nothing you
              import leaves the phone.
            </ThemedText>
            <ThemedText themeColor="textSecondary">
              Expect mistakes, above all in names and rare words, and with music or several people at
              once. You can correct every part. It uses about 2 GB of memory while writing.
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Whisper Large v3 Turbo by OpenAI, trained for Hebrew by ivrit.ai (Apache 2.0), Whisper Base by
              OpenAI and Silero VAD (MIT).
            </ThemedText>
            <ThemedText style={dialogStyles.label} accessibilityLiveRegion="polite">
              {state.model === 'ready' && 'The models are downloaded.'}
              {state.model === 'missing' && 'The models are not downloaded.'}
              {state.model === 'downloading' &&
                (percent < 100 ? 'Downloading the models…' : 'Checking the download…')}
              {state.model === 'unknown' && 'Checking the models…'}
            </ThemedText>
            {state.model === 'downloading' && (
              <>
                <ProgressBar label="Download" value={state.progress} />
                <ThemedText themeColor="textSecondary">
                  {percent}%. Keep the app open until it is done.
                </ThemedText>
              </>
            )}
            {state.problem !== null && (
              <ThemedText themeColor="danger" accessibilityLiveRegion="polite">
                {PROBLEMS[state.problem]}
              </ThemedText>
            )}
            {(state.model === 'missing' || state.model === 'downloading') && (
              <View style={styles.row}>
                <ThemedText style={styles.label}>Download over Wi-Fi only</ThemedText>
                <Switch
                  accessibilityLabel="Download over Wi-Fi only"
                  value={wifiOnly}
                  onValueChange={setWifiOnly}
                  disabled={state.model === 'downloading'}
                />
              </View>
            )}
            {state.model === 'missing' && (
              <Button label="Download models" primary onPress={() => model.download({ wifiOnly })} />
            )}
            {state.model === 'downloading' && (
              <Button label="Cancel download" onPress={model.cancelDownload} />
            )}
            {state.model === 'ready' && <Button label="Delete models" onPress={confirmDelete} />}
          </>
        )}
      </ScrollView>
    </DialogScreen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  label: {
    flex: 1,
  },
});
