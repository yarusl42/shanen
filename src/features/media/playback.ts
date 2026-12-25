import type { VideoPlayer } from 'expo-video';

/** Playing goes on there, if it was playing. */
export function goTo(player: VideoPlayer, ms: number) {
  player.currentTime = ms / 1000;
}
