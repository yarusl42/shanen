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

import { nativeTranslator } from './native';
import { createTranslationService, type TranslationService, type TranslationState } from './service';

type TranslationContextValue = {
  service: TranslationService;
  state: TranslationState;
  wifiOnly: boolean;
  setWifiOnly: (value: boolean) => void;
};

const TranslationContext = createContext<TranslationContextValue | null>(null);

/** Lives above the screens, so a model download continues while the user moves around. */
export function TranslationProvider({ children }: PropsWithChildren) {
  const db = useDatabase();
  const [service] = useState(() => createTranslationService(nativeTranslator));
  const state = useSyncExternalStore(service.subscribe, service.getState);
  const [wifiOnly, setWifiOnly] = useState(() => getSetting(db, 'translationWifiOnly') !== 'false');

  useEffect(() => {
    service.refresh();
  }, [service]);

  const value = useMemo(
    () => ({
      service,
      state,
      wifiOnly,
      setWifiOnly(next: boolean) {
        setSetting(db, 'translationWifiOnly', String(next));
        setWifiOnly(next);
      },
    }),
    [db, service, state, wifiOnly]
  );
  return <TranslationContext value={value}>{children}</TranslationContext>;
}

export function useTranslation(): TranslationContextValue {
  const value = use(TranslationContext);
  if (value === null) throw new Error('useTranslation must be used inside TranslationProvider');
  return value;
}
