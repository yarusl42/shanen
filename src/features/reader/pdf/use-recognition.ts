import { useEffect, useState, useSyncExternalStore } from 'react';

import { useDatabase } from '@/db/database-provider';
import { getSetting, setSetting } from '@/db/settings';
import { getConnection } from '@/features/phonetics/native';

import { nativePdf } from './native';
import { createRecognitionService } from './recognition';

/** One for the whole app, so a download goes on when its screen is closed. */
const service = createRecognitionService(nativePdf, getConnection);

export function useRecognition() {
  const db = useDatabase();
  const state = useSyncExternalStore(service.subscribe, service.getState);
  const [wifiOnly, setWifiOnly] = useState(() => getSetting(db, 'recognitionWifiOnly') !== 'false');
  useEffect(() => {
    service.refresh();
  }, []);
  return {
    service,
    state,
    wifiOnly,
    setWifiOnly(next: boolean) {
      setSetting(db, 'recognitionWifiOnly', String(next));
      setWifiOnly(next);
    },
  };
}
