import { useCallback, useEffect, useState } from 'react';

import { play, stop, type PlaybackState } from './player';

/** Plays one recording at a time, and stops it when the component goes away. */
export function usePlayback() {
  const [state, setState] = useState<PlaybackState>('idle');
  useEffect(() => () => stop(setState), []);
  return {
    state,
    play: useCallback((uri: string) => play(uri, setState), []),
    stop: useCallback(() => stop(setState), []),
    fail: useCallback(() => setState('failed'), []),
  };
}
