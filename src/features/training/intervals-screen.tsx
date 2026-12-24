import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { Button } from '@/components/button';
import { DialogScreen, dialogStyles } from '@/components/dialog-screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { checkLadder, DEFAULT_LADDER, formatInterval, parseInterval, RETRY_STAGE } from './scheduler';
import { useTraining } from './training-provider';

export function IntervalsScreen() {
  const router = useRouter();
  const theme = useTheme();
  const training = useTraining();
  const [texts, setTexts] = useState(() => training.getLadder().map(formatInterval));
  const [problem, setProblem] = useState<string | null>(null);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/training'));

  const change = (next: string[]) => {
    setTexts(next);
    setProblem(null);
  };

  const save = () => {
    const ladder = texts.map(parseInterval);
    const found = checkLadder(ladder);
    if (found !== null) {
      setProblem(found);
      return;
    }
    training.setLadder(ladder);
    close();
  };

  return (
    <DialogScreen
      title="Review intervals"
      closeLabel="Cancel"
      onClose={close}
      action={{ label: 'Save', onPress: save }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={dialogStyles.form}>
        <ThemedText>
          A word you know on the first try moves up one stage and comes back after that stage’s
          interval. If you only remember it after a mistake, it goes to stage {RETRY_STAGE}. If you
          skip it, it goes back to the start and stays due.
        </ThemedText>
        <ThemedText themeColor="textSecondary">
          Use m, h or d for minutes, hours or days. Changes apply to future reviews; dates that are
          already set stay the same.
        </ThemedText>
        {problem !== null && (
          <ThemedText themeColor="danger" accessibilityLiveRegion="polite">
            {problem}
          </ThemedText>
        )}
        {texts.map((text, index) => (
          <View key={index} style={styles.row}>
            <ThemedText style={styles.label}>Stage {index + 1}</ThemedText>
            <TextInput
              accessibilityLabel={`Interval of stage ${index + 1}`}
              value={text}
              onChangeText={(value) => change(texts.map((old, i) => (i === index ? value : old)))}
              autoCapitalize="none"
              autoCorrect={false}
              style={[
                styles.input,
                { color: theme.text, backgroundColor: theme.backgroundElement },
              ]}
            />
          </View>
        ))}
        <Button
          label="Restore defaults"
          onPress={() => change(DEFAULT_LADDER.map(formatInterval))}
        />
      </ScrollView>
    </DialogScreen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  label: {
    flex: 1,
  },
  input: {
    width: 120,
    minHeight: 48,
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    fontSize: 16,
  },
});
