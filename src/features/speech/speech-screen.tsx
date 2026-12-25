import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { Button } from '@/components/button';
import { Choice } from '@/components/choice';
import { DialogScreen, dialogStyles } from '@/components/dialog-screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { VOICES } from './assets';
import { useSpeech } from './speech-provider';

/** The key, voice and limit for making recordings. */
export function SpeechScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { speech, shown } = useSpeech();
  const usage = shown.getUsage();
  const hasKey = shown.hasKey();
  const [apiKey, setApiKey] = useState('');
  const [limit, setLimit] = useState(String(usage.limit));
  const [error, setError] = useState<string | null>(null);
  const validLimit = /^\d{1,8}$/.test(limit.trim());

  const inputStyle = [
    styles.input,
    { color: theme.text, backgroundColor: theme.backgroundElement },
  ];

  const saveKey = async () => {
    try {
      await speech.saveKey(apiKey);
      setApiKey('');
      setError(null);
    } catch {
      setError('The key could not be saved on this phone.');
    }
  };

  const confirmRemove = () =>
    Alert.alert('Remove the API key?', 'Recordings you already have can still be played.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () =>
          speech.removeKey().catch(() => setError('The key could not be removed. Try again.')),
      },
    ]);

  return (
    <DialogScreen
      title="Speech"
      closeLabel="Close"
      onClose={() => (router.canGoBack() ? router.back() : router.replace('/'))}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={dialogStyles.form}>
        <ThemedText>
          Google Cloud makes the recordings of Hebrew words, with your own API key. Each one is made
          once, only when you ask for it, and then plays from this phone without internet.
        </ThemedText>
        <ThemedText themeColor="textSecondary">
          The Hebrew text you ask for is sent to Google. Google may charge your account when you use
          more than its free amount.
        </ThemedText>

        <ThemedText accessibilityRole="header" type="smallBold">
          Google Cloud API key
        </ThemedText>
        <ThemedText accessibilityLiveRegion="polite">
          {hasKey === null && 'Checking for a key…'}
          {hasKey === true && 'A key is saved on this phone, encrypted. It is never shown.'}
          {hasKey === false && 'No key is saved.'}
        </ThemedText>
        <TextInput
          accessibilityLabel="API key"
          placeholder={hasKey ? 'Paste a new key to replace it' : 'Paste your key'}
          placeholderTextColor={theme.textSecondary}
          value={apiKey}
          onChangeText={setApiKey}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          importantForAutofill="no"
          style={inputStyle}
        />
        {error !== null && (
          <ThemedText themeColor="danger" accessibilityLiveRegion="polite">
            {error}
          </ThemedText>
        )}
        <Button label="Save key" primary disabled={apiKey.trim() === ''} onPress={saveKey} />
        {hasKey === true && <Button label="Remove key" onPress={confirmRemove} />}
        <ThemedText type="small" themeColor="textSecondary">
          In the Google Cloud console, allow the key to use only the Cloud Text-to-Speech API, and
          set a quota there.
        </ThemedText>

        <ThemedText accessibilityRole="header" type="smallBold">
          Voice
        </ThemedText>
        <View style={styles.choices}>
          {VOICES.map((voice) => (
            <Choice
              key={voice}
              role="radio"
              label={`Voice ${voice.slice(-1)}`}
              selected={shown.getVoice() === voice}
              onPress={() => speech.setVoice(voice)}
            />
          ))}
        </View>
        <ThemedText type="small" themeColor="textSecondary">
          Words need a new recording in another voice. The old ones stay until then, and are used
          again if you change back.
        </ThemedText>

        <ThemedText accessibilityRole="header" type="smallBold">
          This month
        </ThemedText>
        <ThemedText>
          {usage.characters} of {usage.limit} characters, in {usage.requests}{' '}
          {usage.requests === 1 ? 'request' : 'requests'}.
        </ThemedText>
        <TextInput
          accessibilityLabel="Most characters per month"
          placeholder="Most characters per month"
          placeholderTextColor={theme.textSecondary}
          keyboardType="number-pad"
          value={limit}
          onChangeText={setLimit}
          style={inputStyle}
        />
        <Button
          label="Save limit"
          disabled={!validLimit || Number(limit) === usage.limit}
          onPress={() => speech.setMonthlyLimit(Number(limit))}
        />
        <ThemedText type="small" themeColor="textSecondary">
          The app stops at this limit. It counts only what this app sent from this phone, so it does
          not replace a quota and a budget alert in Google Cloud.
        </ThemedText>
      </ScrollView>
    </DialogScreen>
  );
}

const styles = StyleSheet.create({
  input: {
    minHeight: 48,
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    fontSize: 16,
  },
  choices: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
});
