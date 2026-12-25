import { useMemo } from 'react';

import { useDatabase } from '@/db/database-provider';

import { createReaderRepository, type ReaderRepository } from './repository';

export function useReaderRepository(): ReaderRepository {
  const db = useDatabase();
  return useMemo(() => createReaderRepository(db), [db]);
}
