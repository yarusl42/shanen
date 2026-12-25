import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { Button } from '@/components/button';
import { DialogScreen, dialogStyles } from '@/components/dialog-screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { useExamples } from './example-provider';
import { MODEL, type DownloadProblem } from './service';

const SIZE = `${(MODEL.bytes / 1_000_000_000).toFixed(1)} GB`;

const PROBLEMS: Record<DownloadProblem, string> = {
  offline: 'You are offline. Connect to the internet to download the model.',
  'wifi-required': 'Connect to Wi-Fi, or allow downloading over mobile data.',
  'no-space': `There is not enough free storage. The model needs ${SIZE}.`,
  corrupt: 'The downloaded file was damaged and has been removed. Try again.',
  failed: 'The download stopped. Try again to continue where it left off.',
};

/** Status, download and removal of the model that writes example sentences. */
export function ExamplesScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { service, state, wifiOnly, setWifiOnly } = useExamples();
  const percent = Math.floor(state.progress * 100);

  useEffect(() => {
    service.refresh();
  }, [service]);

  const confirmDelete = () =>
    Alert.alert(
      'Delete the model?',
      `This frees ${SIZE}. Your words keep their examples.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => service.deleteModel() },
      ]
    );

  return (
    <DialogScreen
      title="Example sentences"
      closeLabel="Close"
      onClose={() => (router.canGoBack() ? router.back() : router.replace('/'))}>
      <ScrollView contentContainerStyle={dialogStyles.form}>
        {state.model === 'unsupported' ? (
          <ThemedText>
            Examples cannot be generated in this build of the app. If you opened it in Expo Go, open
            the installed app instead. You can always enter examples yourself.
          </ThemedText>
        ) : (
          <>
            <ThemedText>
              The app can write a short Hebrew example for a word on this phone. This needs the
              DictaLM 3.0 model, a one-time download of {SIZE}. After that it works offline.
            </ThemedText>
            <ThemedText themeColor="textSecondary">
              It is a small model. Roughly one sentence in four has a wrong meaning, a grammar
              mistake or odd wording, so check each one before you save it. It uses about
              1.7 GB of memory while writing.
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              DictaLM 3.0 1.7B Instruct by Dicta (dicta.org.il), licensed under Apache 2.0.
            </ThemedText>

            <ThemedText style={styles.status} accessibilityLiveRegion="polite">
              {state.model === 'ready' && 'The model is downloaded.'}
              {state.model === 'missing' && 'The model is not downloaded.'}
              {state.model === 'downloading' &&
                (percent < 100 ? 'Downloading the model…' : 'Checking the download…')}
              {state.model === 'unknown' && 'Checking the model…'}
            </ThemedText>
            {state.model === 'downloading' && (
              <>
                <View
                  accessible
                  accessibilityRole="progressbar"
                  accessibilityLabel="Download"
                  accessibilityValue={{ min: 0, max: 100, now: percent }}
                  style={[styles.track, { backgroundColor: theme.backgroundElement }]}>
                  <View
                    style={[
                      styles.progress,
                      { backgroundColor: theme.accent, width: `${percent}%` },
                    ]}
                  />
                </View>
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
              <Button
                label="Download model"
                primary
                onPress={() => service.download({ wifiOnly })}
              />
            )}
            {state.model === 'downloading' && (
              <Button label="Cancel download" onPress={service.cancelDownload} />
            )}
            {state.model === 'ready' && (
              <>
                <Button label="Write sample sentences" onPress={() => router.push('/example-samples')} />
                <Button label="Delete model" onPress={confirmDelete} />
              </>
            )}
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
  status: {
    fontWeight: 700,
  },
  track: {
    height: Spacing.two,
    borderRadius: Spacing.one,
    overflow: 'hidden',
  },
  progress: {
    height: '100%',
  },
});
