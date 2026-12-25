import {
  createContext,
  use,
  useEffect,
  useState,
  useSyncExternalStore,
  type PropsWithChildren,
} from 'react';
import { AppState } from 'react-native';

import { useDatabase } from '@/db/database-provider';

import { createNativeSpeechService, onOnline } from './native';
import { createRetry } from './retry';
import type { SpeechService, SpeechSnapshot } from './service';

const SpeechContext = createContext<SpeechService | null>(null);

/** Lives above the screens, so that recordings are finished while the user moves around. */
export function SpeechProvider({ children }: PropsWithChildren) {
  const db = useDatabase();
  const [service] = useState(() => createNativeSpeechService(db));

  useEffect(() => {
    // Speech is an extra: when it fails, everything else must go on.
    const report = () => console.warn('Could not update the recordings');
    const { retry, cancel } = createRetry(() =>
      service.retryPending().catch(() => {
        report();
        return true;
      })
    );
    try {
      service.cleanUp();
    } catch {
      report();
    }
    service.refreshKey().then(retry).catch(report);
    const stopListening = onOnline(retry);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') retry();
    });
    return () => {
      cancel();
      stopListening();
      appState.remove();
    };
  }, [service]);

  return <SpeechContext value={service}>{children}</SpeechContext>;
}

/** The service, and what to show. Read anything to show from `shown`, which changes with it. */
export function useSpeech(): { speech: SpeechService; shown: SpeechSnapshot } {
  const speech = use(SpeechContext);
  if (speech === null) throw new Error('useSpeech must be used inside SpeechProvider');
  const shown = useSyncExternalStore(speech.subscribe, speech.getSnapshot);
  return { speech, shown };
}
