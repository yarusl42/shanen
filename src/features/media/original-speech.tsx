import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';

import { useMedia } from './media-provider';
import { openVideo } from './open';
import type { Heard } from './repository';
import { formatTime } from './segments';
import { hasTimes } from './text-source';

type Props = { heard: Heard; onRemove: () => void };

/** Tells in which video a word was heard, and opens it. Training does not use it. */
export function OriginalSpeech({ heard, onRemove }: Props) {
  const { mediaId, startMs } = heard;
  const { repository } = useMedia();
  const [media] = useState(() => repository.get(mediaId));
  if (!media) return null;

  return (
    <View style={styles.section}>
      <ThemedText type="small" themeColor="textSecondary">
        Heard in “{media.title}”{hasTimes(media) && ` at ${formatTime(startMs)}`}
      </ThemedText>
      <View style={styles.row}>
        <Button label="Open video" onPress={() => openVideo(media)} />
        <Button label="Detach" onPress={onRemove} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
});
