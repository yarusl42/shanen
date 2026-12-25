import {
  createContext,
  use,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type PropsWithChildren,
} from 'react';
import { AppState } from 'react-native';

import { useDatabase } from '@/db/database-provider';
import { getSetting, setSetting } from '@/db/settings';
import { getConnection } from '@/features/phonetics/native';

import { loadModel, nativeModelFiles } from './native';
import { createExampleService, type ExampleService, type ExampleState } from './service';

type ExampleContextValue = {
  service: ExampleService;
  state: ExampleState;
  wifiOnly: boolean;
  setWifiOnly: (value: boolean) => void;
};

const ExampleContext = createContext<ExampleContextValue | null>(null);

/** Lives above the screens, so a model download continues while the user moves around. */
export function ExampleProvider({ children }: PropsWithChildren) {
  const db = useDatabase();
  const [service] = useState(() =>
    createExampleService(nativeModelFiles, loadModel, getConnection)
  );
  const state = useSyncExternalStore(service.subscribe, service.getState);
  const [wifiOnly, setWifiOnly] = useState(() => getSetting(db, 'examplesWifiOnly') !== 'false');

  useEffect(() => {
    service.refresh();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'background') service.release();
    });
    return () => subscription.remove();
  }, [service]);

  const value = useMemo(
    () => ({
      service,
      state,
      wifiOnly,
      setWifiOnly(next: boolean) {
        setSetting(db, 'examplesWifiOnly', String(next));
        setWifiOnly(next);
      },
    }),
    [db, service, state, wifiOnly]
  );
  return <ExampleContext value={value}>{children}</ExampleContext>;
}

export function useExamples(): ExampleContextValue {
  const value = use(ExampleContext);
  if (value === null) throw new Error('useExamples must be used inside ExampleProvider');
  return value;
}
