import { useFocusEffect, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import type { ReviewState, VocabularyEntry } from '@/db/schema';
import { useDictionaries } from '@/features/dictionaries/dictionary-provider';
import { useTraining } from '@/features/training/training-provider';
import { useTheme } from '@/hooks/use-theme';

import { detectLanguage } from './text';
import { VocabularyItem } from './vocabulary-item';
import { useVocabulary } from './vocabulary-provider';

export function VocabularyScreen() {
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { active } = useDictionaries();
  const { repository, query, setQuery } = useVocabulary();
  const [entries, setEntries] = useState<VocabularyEntry[]>([]);
  const [progress, setProgress] = useState<{ byWord: Map<string, ReviewState[]>; now: number }>({
    byWord: new Map(),
    now: 0,
  });
  const listRef = useRef<FlatList<VocabularyEntry>>(null);

  // Runs when the query changes and when returning from the entry screen.
  useFocusEffect(
    useCallback(() => {
      setEntries(repository.search(query));
    }, [repository, query])
  );

  const training = useTraining();
  useFocusEffect(
    useCallback(() => {
      setProgress({ byWord: training.getProgress(active.id), now: Date.now() });
    }, [training, active.id])
  );

  // A new first entry means a new search or a just-added word: show it.
  const firstId = entries[0]?.id;
  useEffect(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [firstId]);

  const openEntry = (id: string) => router.push({ pathname: '/entry', params: { id } });
  const addEntry = () => router.push({ pathname: '/entry', params: { prefill: query.trim() } });
  const searching = query.trim() !== '';

  return (
    <ThemedView
      style={[
        styles.screen,
        { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right },
      ]}>
      <View style={styles.content}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Dictionary: ${active.name}`}
          accessibilityHint="Opens the list of dictionaries"
          onPress={() => router.push('/dictionaries')}
          style={({ pressed }) => [styles.switcher, pressed && styles.pressed]}>
          <ThemedText numberOfLines={1} style={styles.title}>
            {active.name}
          </ThemedText>
          <SymbolView
            name={{ ios: 'chevron.down', android: 'expand_more', web: 'expand_more' }}
            tintColor={theme.textSecondary}
            size={28}
          />
        </Pressable>
        <View style={styles.searchRow}>
          <TextInput
            accessibilityLabel="Search Hebrew or English"
            placeholder="Search Hebrew or English"
            placeholderTextColor={theme.textSecondary}
            value={query}
            onChangeText={setQuery}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            style={[
              styles.search,
              {
                color: theme.text,
                backgroundColor: theme.backgroundElement,
                textAlign: detectLanguage(query) === 'hebrew' ? 'right' : 'left',
              },
            ]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add word"
            onPress={addEntry}
            style={({ pressed }) => [
              styles.add,
              { backgroundColor: theme.accent },
              pressed && styles.pressed,
            ]}>
            <SymbolView
              name={{ ios: 'plus', android: 'add', web: 'add' }}
              tintColor={theme.onAccent}
              size={28}
            />
          </Pressable>
        </View>
        <FlatList
          ref={listRef}
          data={entries}
          keyExtractor={(entry) => entry.id}
          renderItem={({ item }) => (
            <VocabularyItem
              entry={item}
              progress={progress.byWord.get(item.id)}
              now={progress.now}
              onPress={openEntry}
            />
          )}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={[
            styles.list,
            { paddingBottom: insets.bottom + Spacing.three },
          ]}
          ListEmptyComponent={
            <View style={styles.empty}>
              <ThemedText style={styles.emptyTitle}>
                {searching ? 'No matches' : 'No words yet'}
              </ThemedText>
              <ThemedText themeColor="textSecondary" style={styles.emptyText}>
                {searching
                  ? 'Tap + to add what you typed as a new word.'
                  : 'Tap + to add your first word or phrase.'}
              </ThemedText>
            </View>
          }
        />
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: 'center',
  },
  content: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  title: {
    fontSize: 28,
    lineHeight: 36,
    fontWeight: 700,
    flexShrink: 1,
  },
  switcher: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    maxWidth: '100%',
    gap: Spacing.one,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  searchRow: {
    flexDirection: 'row',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
  },
  search: {
    flex: 1,
    minHeight: 48,
    borderRadius: Spacing.three,
    paddingHorizontal: Spacing.three,
    fontSize: 16,
  },
  add: {
    width: 48,
    height: 48,
    borderRadius: Spacing.three,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
  list: {
    flexGrow: 1,
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.one,
  },
  empty: {
    alignItems: 'center',
    gap: Spacing.one,
    paddingTop: Spacing.six,
    paddingHorizontal: Spacing.four,
  },
  emptyTitle: {
    fontSize: 20,
    lineHeight: 28,
    fontWeight: 700,
  },
  emptyText: {
    textAlign: 'center',
  },
});
