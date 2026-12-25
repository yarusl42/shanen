import { useFocusEffect, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useDictionaries } from '@/features/dictionaries/dictionary-provider';
import { useTheme } from '@/hooks/use-theme';

import { removeFolder, removeOrphans } from './files';
import { directionOf } from './model';
import { useReaderRepository } from './reader-context';
import type { DocumentSummary } from './repository';

let cleaned = false;

/** The texts of the active dictionary. */
export function LibraryScreen() {
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { active } = useDictionaries();
  const repository = useReaderRepository();
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);

  const refresh = useCallback(
    () => setDocuments(repository.list(active.id)),
    [repository, active.id]
  );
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

  const confirmDelete = (document: DocumentSummary) =>
    Alert.alert(
      `Delete “${document.title}”?`,
      'This removes the text, your place in it and the niqqud you added. Words you saved stay in the dictionary.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            repository.remove(document.id);
            try {
              removeFolder(document.id);
            } catch (error) {
              console.warn('Could not remove the files', error); // The next start tries again.
            }
            refresh();
          },
        },
      ]
    );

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
              Reader
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
              {active.name}
            </ThemedText>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Import a text"
            onPress={() => router.push('/reader-import')}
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
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/media')}
          style={({ pressed }) => [styles.media, pressed && styles.pressed]}>
          <SymbolView
            name={{ ios: 'play.rectangle', android: 'smart_display', web: 'smart_display' }}
            tintColor={theme.accent}
            size={24}
          />
          <ThemedText themeColor="accent" style={styles.bold}>
            Videos and recordings
          </ThemedText>
        </Pressable>
        <FlatList
          data={documents}
          keyExtractor={({ id }) => id}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + Spacing.three }]}
          renderItem={({ item }) => (
            <View style={[styles.item, { backgroundColor: theme.backgroundElement }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityHint="Opens the text"
                onPress={() => router.navigate({ pathname: '/read', params: { id: item.id } })}
                style={({ pressed }) => [styles.open, pressed && styles.pressed]}>
                <ThemedText
                  numberOfLines={2}
                  style={[styles.bold, directionOf(item.title) === 'rtl' && styles.rtl]}>
                  {item.title}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {item.format.toUpperCase()} ·{' '}
                  {item.progress === null ? 'Not started' : `${Math.round(item.progress * 100)}% read`}
                  {item.missingPages > 0 &&
                    ` · ${item.missingPages} ${item.missingPages === 1 ? 'page' : 'pages'} without text`}
                </ThemedText>
              </Pressable>
              {item.format === 'pdf' && (
                <IconButton
                  label={`Pages of ${item.title}`}
                  icon={{ ios: 'doc.text.viewfinder', android: 'document_scanner', web: 'document_scanner' }}
                  onPress={() => router.push({ pathname: '/reader-pages', params: { id: item.id } })}
                />
              )}
              <IconButton
                label={`Delete ${item.title}`}
                icon={{ ios: 'trash', android: 'delete', web: 'delete' }}
                onPress={() => confirmDelete(item)}
              />
            </View>
          )}
          ListEmptyComponent={
            <View style={styles.empty}>
              <ThemedText style={styles.emptyTitle}>Nothing to read yet</ThemedText>
              <ThemedText themeColor="textSecondary" style={styles.emptyText}>
                Tap + to import a text, EPUB or PDF file from this phone.
              </ThemedText>
            </View>
          }
        />
      </View>
    </ThemedView>
  );
}

type IconButtonProps = {
  label: string;
  icon: React.ComponentProps<typeof SymbolView>['name'];
  onPress: () => void;
};

function IconButton({ label, icon, onPress }: IconButtonProps) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.icon, pressed && styles.pressed]}>
      <SymbolView name={icon} tintColor={theme.textSecondary} size={24} />
    </Pressable>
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
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  heading: {
    flex: 1,
  },
  media: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    minHeight: 48,
    paddingHorizontal: Spacing.three,
  },
  title: {
    fontSize: 28,
    lineHeight: 36,
    fontWeight: 700,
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
