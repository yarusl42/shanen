import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { Button } from '@/components/button';
import { DialogScreen, dialogStyles } from '@/components/dialog-screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import type { DownloadProblem } from './service';
import { useTranslation } from './translation-provider';

const PROBLEMS: Record<DownloadProblem, string> = {
  offline: 'You are offline. Connect to the internet to download the model.',
  'wifi-required': 'Connect to Wi-Fi, or allow downloading over mobile data.',
  failed: 'The download failed. Try again.',
};

/** Status and download of the on-device translation model. */
export function TranslationScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { service, state, wifiOnly, setWifiOnly } = useTranslation();

  useEffect(() => {
    service.refresh();
  }, [service]);

  return (
    <DialogScreen
      title="Offline translation"
      closeLabel="Close"
      onClose={() => (router.canGoBack() ? router.back() : router.replace('/'))}>
      <ScrollView contentContainerStyle={dialogStyles.form}>
        {state.model === 'unsupported' ? (
          <ThemedText>
            Translation is not available in this build of the app. You can still enter translations
            yourself.
          </ThemedText>
        ) : (
          <>
            <ThemedText>
              The app can translate between Hebrew and English on this phone. This needs Google’s
              Hebrew model, a one-time download of roughly 30 MB. After that it works offline.
            </ThemedText>
            <ThemedText themeColor="textSecondary">
              Without it you can still enter translations yourself.
            </ThemedText>

            <View style={styles.row} accessibilityLiveRegion="polite">
              {state.model === 'downloading' && <ActivityIndicator color={theme.accent} />}
              <ThemedText style={styles.status}>
                {state.model === 'ready' && 'The model is downloaded.'}
                {state.model === 'missing' && 'The model is not downloaded.'}
                {state.model === 'downloading' && 'Downloading the model…'}
                {state.model === 'unknown' && 'Checking the model…'}
              </ThemedText>
            </View>
            {state.problem !== null && (
              <ThemedText themeColor="danger" accessibilityLiveRegion="polite">
                {PROBLEMS[state.problem]}
              </ThemedText>
            )}

            {state.model !== 'ready' && (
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
              <Button label="Stop waiting" onPress={service.cancelDownload} />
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
    flex: 1,
    fontWeight: 700,
  },
});
