import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';

export type PlaybackState = 'idle' | 'playing' | 'failed';

const LOAD_TIMEOUT = 5_000;

/** The one recording being played. Starting another stops it, so sounds never overlap. */
let current: { player: AudioPlayer; onState: (state: PlaybackState) => void } | null = null;
let prepared = false;

/** On Android, `remove` alone lets the sound go on, and only `release` frees the player. */
function dispose(player: AudioPlayer) {
  player.pause();
  player.remove();
  player.release();
}

/** Stops whatever is playing. Does nothing when `onState` is given and belongs to another. */
export function stop(onState?: (state: PlaybackState) => void) {
  if (!current || (onState && current.onState !== onState)) return;
  const stopped = current;
  current = null;
  dispose(stopped.player);
  stopped.onState('idle');
}

/** Plays a file from the start. `onState` is told when it ends, is replaced, or cannot be played. */
export function play(uri: string, onState: (state: PlaybackState) => void) {
  stop();
  if (!prepared) {
    prepared = true;
    setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: false,
      interruptionMode: 'duckOthers',
    }).catch(() => {});
  }
  try {
    const player = createAudioPlayer({ uri });
    current = { player, onState };
    player.addListener('playbackStatusUpdate', ({ didJustFinish, error }) => {
      if (current?.player !== player) return;
      if (error) {
        current = null;
        dispose(player);
        onState('failed');
      } else if (didJustFinish) {
        stop();
      }
    });
    player.play();
    onState('playing');
  } catch {
    current = null;
    onState('failed');
  }
}

/** Whether the system can decode the file. Makes no sound. */
export function canOpen(uri: string): Promise<boolean> {
  return new Promise((resolve) => {
    const player = createAudioPlayer({ uri });
    let finished = false;
    const finish = (result: boolean) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      dispose(player);
      resolve(result);
    };
    const timer = setTimeout(() => finish(player.isLoaded && player.duration > 0), LOAD_TIMEOUT);
    player.addListener('playbackStatusUpdate', ({ isLoaded, duration, error }) => {
      if (error) finish(false);
      else if (isLoaded && duration > 0) finish(true);
    });
  });
}
