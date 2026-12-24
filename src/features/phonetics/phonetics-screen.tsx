import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { Button } from '@/components/button';
import { DialogScreen, dialogStyles } from '@/components/dialog-screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { usePhonetics } from './phonetics-provider';
import { MODEL, type DownloadProblem } from './service';

const SIZE = `${Math.round(MODEL.bytes / 1_000_000)} MB`;

const PROBLEMS: Record<DownloadProblem, string> = {
  offline: 'You are offline. Connect to the internet to download the model.',
  'wifi-required': 'Connect to Wi-Fi, or allow downloading over mobile data.',
  'no-space': `There is not enough free storage. The model needs ${SIZE}.`,
  corrupt: 'The downloaded file was damaged and has been removed. Try again.',
  failed: 'The download stopped. Try again to continue where it left off.',
};

/** Status, download and removal of the niqqud and pronunciation model. */
export function PhoneticsScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { service, state, wifiOnly, setWifiOnly } = usePhonetics();
  const percent = Math.floor(state.progress * 100);

  useEffect(() => {
    service.refresh();
  }, [service]);

  const confirmDelete = () =>
    Alert.alert(
      'Delete the model?',
      `This frees ${SIZE}. Your words keep their niqqud and pronunciation.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => service.deleteModel() },
      ]
    );

  return (
    <DialogScreen
      title="Niqqud and pronunciation"
      closeLabel="Close"
      onClose={() => (router.canGoBack() ? router.back() : router.replace('/'))}>
      <ScrollView contentContainerStyle={dialogStyles.form}>
        {state.model === 'unsupported' ? (
          <ThemedText>
            Niqqud and pronunciation cannot be generated in this build of the app. You can still
            enter them yourself.
          </ThemedText>
        ) : (
          <>
            <ThemedText>
              The app can add niqqud to Hebrew words and spell them in Latin letters on this phone.
              This needs the Phonikud model, a one-time download of {SIZE}. After that it works
              offline.
            </ThemedText>
            <ThemedText themeColor="textSecondary">
              The model makes mistakes, mostly with stress and with words that have several
              readings. You can correct every result, or enter it yourself without the model.
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Phonikud (phonikud.github.io) is based on DictaBERT by Dicta. Both are licensed under
              CC BY 4.0.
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
                <Button label="Check samples" onPress={() => router.push('/phonetics-samples')} />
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
