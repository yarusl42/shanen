import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { Button } from '@/components/button';
import { Choice } from '@/components/choice';
import { DialogScreen, dialogStyles } from '@/components/dialog-screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { VOICES } from './assets';
import { PROBLEMS } from './problems';
import { useSpeech } from './speech-provider';

/** The voice and limit for making recordings. */
export function SpeechScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { speech, shown } = useSpeech();
  const usage = shown.getUsage();
  const [limit, setLimit] = useState(String(usage.limit));
  const validLimit = /^\d{1,8}$/.test(limit.trim());

  const inputStyle = [
    styles.input,
    { color: theme.text, backgroundColor: theme.backgroundElement },
  ];

  return (
    <DialogScreen
      title="Speech"
      closeLabel="Close"
      onClose={() => (router.canGoBack() ? router.back() : router.replace('/'))}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={dialogStyles.form}>
        <ThemedText>
          Google Cloud makes the recordings of Hebrew words. Each one is made once, only when you ask
          for it. It is kept on this phone and then plays without internet.
        </ThemedText>
        <ThemedText themeColor="textSecondary">
          The Hebrew text you ask for is sent to Google. Google may charge your account when you use
          more than its free amount.
        </ThemedText>

        {!shown.hasKey && <ThemedText themeColor="danger">{PROBLEMS['no-key']}</ThemedText>}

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
