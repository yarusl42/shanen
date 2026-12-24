import {
  createContext,
  use,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type PropsWithChildren,
} from 'react';

import { useDatabase } from '@/db/database-provider';
import { getSetting, setSetting } from '@/db/settings';

import { getConnection, nativePhonetics } from './native';
import { createPhoneticsService, type PhoneticsService, type PhoneticsState } from './service';

type PhoneticsContextValue = {
  service: PhoneticsService;
  state: PhoneticsState;
  wifiOnly: boolean;
  setWifiOnly: (value: boolean) => void;
};

const PhoneticsContext = createContext<PhoneticsContextValue | null>(null);

/** Lives above the screens, so a model download continues while the user moves around. */
export function PhoneticsProvider({ children }: PropsWithChildren) {
  const db = useDatabase();
  const [service] = useState(() => createPhoneticsService(nativePhonetics, getConnection));
  const state = useSyncExternalStore(service.subscribe, service.getState);
  const [wifiOnly, setWifiOnly] = useState(() => getSetting(db, 'phoneticsWifiOnly') !== 'false');

  useEffect(() => {
    service.refresh();
  }, [service]);

  const value = useMemo(
    () => ({
      service,
      state,
      wifiOnly,
      setWifiOnly(next: boolean) {
        setSetting(db, 'phoneticsWifiOnly', String(next));
        setWifiOnly(next);
      },
    }),
    [db, service, state, wifiOnly]
  );
  return <PhoneticsContext value={value}>{children}</PhoneticsContext>;
}

export function usePhonetics(): PhoneticsContextValue {
  const value = use(PhoneticsContext);
  if (value === null) throw new Error('usePhonetics must be used inside PhoneticsProvider');
  return value;
}
