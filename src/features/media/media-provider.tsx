import { createContext, use, useMemo, type PropsWithChildren } from 'react';

import { useDatabase } from '@/db/database-provider';

import { nativeMedia } from './native';
import { createMediaRepository, type MediaRepository } from './repository';

type MediaContextValue = {
  repository: MediaRepository;
  /** Gives back the permission to read a file, unless another video needs it. */
  release: (address: string) => void;
};

const MediaContext = createContext<MediaContextValue | null>(null);

export function MediaProvider({ children }: PropsWithChildren) {
  const db = useDatabase();
  const value = useMemo(() => {
    const repository = createMediaRepository(db);
    return {
      repository,
      release(address: string) {
        if (address.startsWith('content:') && !repository.usesAddress(address)) nativeMedia?.releaseAccess(address);
      },
    };
  }, [db]);
  return <MediaContext value={value}>{children}</MediaContext>;
}

export function useMedia(): MediaContextValue {
  const value = use(MediaContext);
  if (value === null) throw new Error('useMedia must be used inside MediaProvider');
  return value;
}
