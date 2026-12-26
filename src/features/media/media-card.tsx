import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { Media } from '@/db/schema';
import { directionOf } from '@/features/reader/model';
import { useTheme } from '@/hooks/use-theme';

import { thumbnailUri } from './files';
import { describeStatus } from './labels';
import { openVideo } from './open';
import { formatTime } from './segments';
import { getTextSource, SOURCE_LABELS, type TextSource } from './text-source';

/** Green for what a person wrote, orange for what a machine heard. White text is readable on all. */
const BADGE_COLORS: Record<TextSource, string> = {
  imported: '#1B6B3A',
  'youtube-generated': '#9A4A00',
  generated: '#9A4A00',
};

type Props = {
  media: Media;
  onDelete: () => void;
};

/** One video: open it in another app, or read its text here. */
export function MediaCard({ media, onDelete }: Props) {
  const router = useRouter();
  const theme = useTheme();
  const { id, title, kind, thumbnail, durationMs, status, transcribedMs } = media;
  const source = getTextSource(media);
  const addSubtitles = () => router.push({ pathname: '/media-subtitles', params: { id } });
  const openLabel = kind === 'video' ? 'Open video' : 'Open audio';

  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${openLabel}: ${title}${source === null ? '' : `. Text: ${SOURCE_LABELS[source]}`}`}
          onPress={() => openVideo(media)}
          style={({ pressed }) => [
            styles.picture,
            { backgroundColor: theme.backgroundSelected },
            pressed && styles.pressed,
          ]}>
          {thumbnail !== null ? (
            <Image source={{ uri: thumbnailUri(id, thumbnail) }} contentFit="cover" style={styles.image} />
          ) : (
            <SymbolView
              name={
                kind === 'video'
                  ? { ios: 'play.rectangle', android: 'smart_display', web: 'smart_display' }
                  : { ios: 'waveform', android: 'graphic_eq', web: 'graphic_eq' }
              }
              tintColor={theme.textSecondary}
              size={32}
            />
          )}
          {source !== null && (
            <View style={[styles.badge, { backgroundColor: BADGE_COLORS[source] }]}>
              <ThemedText style={styles.badgeText}>{SOURCE_LABELS[source]}</ThemedText>
            </View>
          )}
        </Pressable>
        <View style={styles.about}>
          <ThemedText numberOfLines={3} style={[styles.bold, directionOf(title) === 'rtl' && styles.rtl]}>
            {title}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {durationMs > 0 && `${formatTime(durationMs)} · `}
            {describeStatus(media)}
          </ThemedText>
        </View>
      </View>

      {status === 'none' && <Button label="Add subtitles" onPress={addSubtitles} />}

      <View style={styles.actions}>
        <Button label={openLabel} onPress={() => openVideo(media)} />
        {transcribedMs > 0 && (
          <Button
            label="Read text"
            primary
            onPress={() => router.navigate({ pathname: '/transcript', params: { id } })}
          />
        )}
        <View style={styles.icons}>
          {status !== 'none' && (
            <IconButton
              label={`Change the subtitles of ${title}`}
              icon={{ ios: 'captions.bubble', android: 'subtitles', web: 'subtitles' }}
              onPress={addSubtitles}
            />
          )}
          <IconButton
            label={`Edit ${title}`}
            icon={{ ios: 'pencil', android: 'edit', web: 'edit' }}
            onPress={() => router.push({ pathname: '/media-edit', params: { id } })}
          />
          <IconButton
            label={`Delete ${title}`}
            icon={{ ios: 'trash', android: 'delete', web: 'delete' }}
            onPress={onDelete}
          />
        </View>
      </View>
    </View>
  );
}

type IconButtonProps = {
  label: string;
  icon: ComponentProps<typeof SymbolView>['name'];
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
  card: {
    gap: Spacing.two,
    padding: Spacing.two,
    borderRadius: Spacing.three,
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  picture: {
    width: 136,
    aspectRatio: 16 / 9,
    borderRadius: Spacing.two,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  badge: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: Spacing.one,
    paddingVertical: Spacing.half,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    lineHeight: 14,
    fontWeight: 700,
    textAlign: 'center',
  },
  about: {
    flex: 1,
    gap: Spacing.half,
  },
  bold: {
    fontWeight: 700,
  },
  rtl: {
    writingDirection: 'rtl',
    textAlign: 'right',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.two,
  },
  /** Together, so that they move to the next line as one. */
  icons: {
    flexDirection: 'row',
    marginLeft: 'auto',
  },
  icon: {
    width: 44,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.6,
  },
});
