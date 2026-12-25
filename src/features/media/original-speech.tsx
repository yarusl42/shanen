import { useEventListener } from 'expo';
import { useVideoPlayer } from 'expo-video';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';

import { mediaExists, mediaUri } from './files';
import { useMedia } from './media-provider';
import { formatTime } from './plan';
import { goTo } from './playback';
import type { Heard } from './repository';

type Props = { heard: Heard; onRemove: () => void };

/** Plays the part of a recording where a word was heard. Training does not use it. */
export function OriginalSpeech({ heard, onRemove }: Props) {
  const { mediaId, startMs, endMs } = heard;
  const { repository } = useMedia();
  const [title] = useState(() => repository.get(mediaId)?.title ?? '');
  const [exists] = useState(() => mediaExists(mediaId));
  const [playing, setPlaying] = useState(false);
  const player = useVideoPlayer(exists ? { uri: mediaUri(mediaId) } : null, (created) => {
    created.timeUpdateEventInterval = 0.1;
  });
  useEventListener(player, 'playingChange', ({ isPlaying }) => setPlaying(isPlaying));
  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    if (currentTime * 1000 >= endMs) player.pause();
  });

  const toggle = () => {
    if (player.playing) return player.pause();
    goTo(player, startMs);
    player.play();
  };

  return (
    <View style={styles.section}>
      <ThemedText type="small" themeColor="textSecondary">
        Heard in “{title}” at {formatTime(startMs)}
        {!exists && '. The recording itself is not on this phone.'}
      </ThemedText>
      <View style={styles.row}>
        {exists && <Button label={playing ? 'Stop' : 'Play original speech'} onPress={toggle} />}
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
