import { useFocusEffect, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, View } from 'react-native';

import { DialogScreen } from '@/components/dialog-screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { Media } from '@/db/schema';
import { useDictionaries } from '@/features/dictionaries/dictionary-provider';
import { directionOf } from '@/features/reader/model';
import { useTheme } from '@/hooks/use-theme';

import { removeFolder, removeOrphans } from './files';
import { describeJob, describeStatus, formatSize } from './labels';
import { useMedia } from './media-provider';
import { formatTime } from './plan';

let cleaned = false;

/** The videos and recordings of the active dictionary. */
export function MediaLibraryScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { active } = useDictionaries();
  const { repository, service, job } = useMedia();
  const [items, setItems] = useState<Media[]>([]);

  const refresh = useCallback(() => setItems(repository.list(active.id)), [repository, active.id]);
  // Also when a transcript has made progress.
  useFocusEffect(useCallback(() => refresh(), [refresh, job?.step])); // eslint-disable-line react-hooks/exhaustive-deps

  // Once per start, when no import can be running yet.
  useEffect(() => {
    if (cleaned || service.isRunning()) return;
    cleaned = true;
    try {
      removeOrphans(repository.allIds());
    } catch (error) {
      console.warn('Could not remove left-over files', error);
    }
  }, [repository, service]);

  const confirmDelete = (item: Media) => {
    if (service.isRunning() && job?.mediaId === item.id) {
      return Alert.alert('A transcript is being made', 'Stop it before you delete this.');
    }
    const words = repository.countWords(item.id);
    Alert.alert(
      `Delete “${item.title}”?`,
      `This removes the app’s copy (${formatSize(item.bytes)}) and the transcript. The file you imported it from is not touched. Words you saved stay in the dictionary${
        words > 0 ? `, but ${words === 1 ? '1 word loses' : `${words} words lose`} the original speech` : ''
      }.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            repository.remove(item.id);
            try {
              removeFolder(item.id);
            } catch (error) {
              console.warn('Could not remove the file', error); // The next start tries again.
            }
            refresh();
          },
        },
      ]
    );
  };

  return (
    <DialogScreen
      title="Videos and recordings"
      closeLabel="Back"
      onClose={() => (router.canGoBack() ? router.back() : router.replace('/reader'))}
      action={{ label: 'Import', onPress: () => router.push('/media-import') }}>
      <FlatList
        data={items}
        keyExtractor={({ id }) => id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {active.name}
          </ThemedText>
        }
        renderItem={({ item }) => (
          <View style={[styles.item, { backgroundColor: theme.backgroundElement }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityHint="Opens the player"
              onPress={() => router.navigate({ pathname: '/watch', params: { id: item.id } })}
              style={({ pressed }) => [styles.open, pressed && styles.pressed]}>
              <ThemedText
                numberOfLines={2}
                style={[styles.bold, directionOf(item.title) === 'rtl' && styles.rtl]}>
                {item.title}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {item.kind === 'video' ? 'Video' : 'Audio'} · {formatTime(item.durationMs)} ·{' '}
                {formatSize(item.bytes)}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {job && job.mediaId === item.id && job.step !== 'ended'
                  ? describeJob(job)
                  : describeStatus(item)}
              </ThemedText>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Delete ${item.title}`}
              onPress={() => confirmDelete(item)}
              style={({ pressed }) => [styles.icon, pressed && styles.pressed]}>
              <SymbolView
                name={{ ios: 'trash', android: 'delete', web: 'delete' }}
                tintColor={theme.textSecondary}
                size={24}
              />
            </Pressable>
          </View>
        )}
        ListEmptyComponent={
          <ThemedText themeColor="textSecondary" style={styles.empty}>
            Nothing here yet. Import a video or a recording from this phone, and the app writes down
            what is said in it.
          </ThemedText>
        }
      />
    </DialogScreen>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: Spacing.two,
    padding: Spacing.three,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Spacing.three,
  },
  open: {
    flex: 1,
    gap: Spacing.half,
    padding: Spacing.three,
  },
  bold: {
    fontWeight: 700,
  },
  rtl: {
    writingDirection: 'rtl',
    textAlign: 'right',
  },
  icon: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.6,
  },
  empty: {
    textAlign: 'center',
    paddingTop: Spacing.six,
  },
});
