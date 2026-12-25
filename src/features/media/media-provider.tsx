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
import { useExamples } from '@/features/examples/example-provider';
import { getConnection } from '@/features/phonetics/native';

import { mediaExists, mediaPath, sound } from './files';
import { createSpeechModel, type ModelState, type SpeechModel } from './model';
import { engine, nativeMedia, nativeSpeechModel } from './native';
import { createMediaRepository, type MediaRepository } from './repository';
import { createTranscriptionService, type Job, type TranscriptionService } from './service';

type MediaContextValue = {
  repository: MediaRepository;
  service: TranscriptionService;
  job: Job | null;
  model: SpeechModel;
  modelState: ModelState;
  wifiOnly: boolean;
  setWifiOnly: (value: boolean) => void;
};

const MediaContext = createContext<MediaContextValue | null>(null);

/** Lives above the screens, so a transcript is still being made while the user moves around. */
export function MediaProvider({ children }: PropsWithChildren) {
  const db = useDatabase();
  const { service: examples } = useExamples();
  const [repository] = useState(() => createMediaRepository(db));
  const [model] = useState(() => createSpeechModel(nativeSpeechModel, getConnection));
  const [service] = useState(() =>
    createTranscriptionService({
      native: nativeMedia,
      engine,
      model,
      sound,
      repository,
      getPath: mediaPath,
      exists: mediaExists,
      beforeLoading: examples.release,
    })
  );
  const job = useSyncExternalStore(service.subscribe, service.getJob);
  const modelState = useSyncExternalStore(model.subscribe, model.getState);
  const [wifiOnly, setWifiOnly] = useState(() => getSetting(db, 'transcriptionWifiOnly') !== 'false');

  useEffect(() => {
    model.refresh();
    return () => service.stop();
  }, [model, service]);

  const value = useMemo(
    () => ({
      repository,
      service,
      job,
      model,
      modelState,
      wifiOnly,
      setWifiOnly(next: boolean) {
        setSetting(db, 'transcriptionWifiOnly', String(next));
        setWifiOnly(next);
      },
    }),
    [db, repository, service, job, model, modelState, wifiOnly]
  );
  return <MediaContext value={value}>{children}</MediaContext>;
}

export function useMedia(): MediaContextValue {
  const value = use(MediaContext);
  if (value === null) throw new Error('useMedia must be used inside MediaProvider');
  return value;
}
