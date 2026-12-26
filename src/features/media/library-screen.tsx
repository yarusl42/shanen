import { useFocusEffect, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import type { Media } from '@/db/schema';
import { useDictionaries } from '@/features/dictionaries/dictionary-provider';
import { useTheme } from '@/hooks/use-theme';

import { copyOf, removeFolder, removeOrphans } from './files';
import { formatSize } from './labels';
import { MediaCard } from './media-card';
import { useMedia } from './media-provider';

let cleaned = false;

/** The videos and recordings of the active dictionary. */
export function MediaLibraryScreen() {
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { active } = useDictionaries();
  const { repository, release } = useMedia();
  const [items, setItems] = useState<Media[]>([]);

  const refresh = useCallback(() => setItems(repository.list(active.id)), [repository, active.id]);
  useFocusEffect(refresh);

  // Once per start, when no import can be running yet.
  useEffect(() => {
    if (cleaned) return;
    cleaned = true;
    try {
      removeOrphans(repository.allIds());
    } catch (error) {
      console.warn('Could not remove left-over files', error);
    }
  }, [repository]);

  const confirmDelete = (item: Media) => {
    const words = repository.countWords(item.id);
    const copied = item.address === null && copyOf(item.id) !== null;
    Alert.alert(
      `Delete “${item.title}”?`,
      `This removes its text${
        copied ? ` and the copy in the app (${formatSize(item.bytes)})` : '. The video itself is not touched'
      }. Words you saved stay in the dictionary${
        words > 0 ? `, but ${words === 1 ? '1 word forgets' : `${words} words forget`} where it was heard` : ''
      }.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            repository.remove(item.id);
            [item.address, item.origin].forEach((address) => address !== null && release(address));
            try {
              removeFolder(item.id);
            } catch (error) {
              console.warn('Could not remove the files', error); // The next start tries again.
            }
            refresh();
          },
        },
      ]
    );
  };

  return (
    <ThemedView
      style={[
        styles.screen,
        { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right },
      ]}>
      <View style={styles.content}>
        <View style={styles.header}>
          <View style={styles.heading}>
            <ThemedText accessibilityRole="header" style={styles.title}>
              Videos
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
              {active.name}
            </ThemedText>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add a video"
            onPress={() => router.push('/media-import')}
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
          data={items}
          keyExtractor={({ id }) => id}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + Spacing.three }]}
          renderItem={({ item }) => (
            <MediaCard
              media={item}
              onDelete={() => confirmDelete(item)}
            />
          )}
          ListEmptyComponent={
            <ThemedText themeColor="textSecondary" style={styles.empty}>
              Nothing here yet. Add a video from YouTube, a link or this phone, and read its subtitles.
            </ThemedText>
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  heading: {
    flex: 1,
  },
  title: {
    fontSize: 28,
    lineHeight: 36,
    fontWeight: 700,
  },
  add: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: {
    gap: Spacing.three,
    padding: Spacing.three,
  },
  pressed: {
    opacity: 0.6,
  },
  empty: {
    textAlign: 'center',
    paddingTop: Spacing.six,
  },
});
