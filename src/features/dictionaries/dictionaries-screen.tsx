import { useFocusEffect, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { DialogScreen } from '@/components/dialog-screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { TransferActions } from '@/features/transfer/transfer-actions';
import { useTheme } from '@/hooks/use-theme';

import { useDictionaries } from './dictionary-provider';
import type { DictionarySummary } from './repository';
import { formatWordCount } from './word-count';

export function DictionariesScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { active, list, select } = useDictionaries();
  const [dictionaries, setDictionaries] = useState<DictionarySummary[]>([]);

  useFocusEffect(useCallback(() => setDictionaries(list()), [list]));

  const choose = (id: string) => {
    select(id);
    router.dismissTo('/'); // Also closes any dialog left open for the previous dictionary.
  };

  return (
    <DialogScreen
      title="Dictionaries"
      closeLabel="Close"
      onClose={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      action={{ label: 'New', onPress: () => router.push('/dictionary') }}>
      <FlatList
        data={dictionaries}
        keyExtractor={(dictionary) => dictionary.id}
        contentContainerStyle={styles.list}
        ListFooterComponent={
          <View style={styles.footer}>
            <TransferActions />
            <Button label="Offline translation" onPress={() => router.push('/translation')} />
            <Button label="Niqqud and pronunciation" onPress={() => router.push('/phonetics')} />
            <Button label="Example sentences" onPress={() => router.push('/examples')} />
            <Button label="Speech" onPress={() => router.push('/speech')} />
            <Button label="Transcripts" onPress={() => router.push('/transcription')} />
            <Button label="Backup and restore" onPress={() => router.push('/backup')} />
          </View>
        }
        renderItem={({ item }) => {
          const selected = item.id === active.id;
          return (
            <View style={[styles.row, { backgroundColor: theme.backgroundElement }]}>
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                accessibilityLabel={`${item.name}, ${formatWordCount(item.wordCount)}`}
                onPress={() => choose(item.id)}
                style={({ pressed }) => [styles.select, pressed && styles.pressed]}>
                <View style={styles.check}>
                  {selected && (
                    <SymbolView
                      name={{ ios: 'checkmark', android: 'check', web: 'check' }}
                      tintColor={theme.accent}
                      size={24}
                    />
                  )}
                </View>
                <View style={styles.text}>
                  <ThemedText style={styles.name}>{item.name}</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {formatWordCount(item.wordCount)}
                  </ThemedText>
                </View>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Rename or delete ${item.name}`}
                onPress={() => router.push({ pathname: '/dictionary', params: { id: item.id } })}
                style={({ pressed }) => [styles.edit, pressed && styles.pressed]}>
                <SymbolView
                  name={{ ios: 'pencil', android: 'edit', web: 'edit' }}
                  tintColor={theme.textSecondary}
                  size={22}
                />
              </Pressable>
            </View>
          );
        }}
      />
    </DialogScreen>
  );
}

const styles = StyleSheet.create({
  list: {
    padding: Spacing.three,
    gap: Spacing.two,
  },
  footer: {
    gap: Spacing.four,
  },
  row: {
    flexDirection: 'row',
    borderRadius: Spacing.three,
  },
  select: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingLeft: Spacing.three,
    paddingVertical: Spacing.two,
    minHeight: 64,
  },
  check: {
    width: 24,
  },
  text: {
    flex: 1,
  },
  name: {
    fontWeight: 700,
  },
  edit: {
    width: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.6,
  },
});
