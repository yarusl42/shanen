import { randomUUID } from 'expo-crypto';
import { createContext, use, useMemo, useState, type PropsWithChildren } from 'react';

import { useDatabase } from '@/db/database-provider';

import { createVocabularyRepository, type VocabularyRepository } from './repository';

type VocabularyContextValue = {
  /** Reads and writes only the active dictionary. */
  repository: VocabularyRepository;
  /** Shared so that saving a new entry can clear a search that would hide it. */
  query: string;
  setQuery: (query: string) => void;
};

const VocabularyContext = createContext<VocabularyContextValue | null>(null);

export function VocabularyProvider({
  children,
  dictionaryId,
}: PropsWithChildren<{ dictionaryId: string }>) {
  const db = useDatabase();
  // The search belongs to the dictionary it was typed in, so switching starts with an empty one.
  const [search, setSearch] = useState({ dictionaryId, query: '' });

  const repository = useMemo(
    () => createVocabularyRepository(db, dictionaryId, { newId: randomUUID }),
    [db, dictionaryId]
  );
  const value = useMemo(
    () => ({
      repository,
      query: search.dictionaryId === dictionaryId ? search.query : '',
      setQuery: (query: string) => setSearch({ dictionaryId, query }),
    }),
    [repository, dictionaryId, search]
  );

  return <VocabularyContext value={value}>{children}</VocabularyContext>;
}

export function useVocabulary(): VocabularyContextValue {
  const value = use(VocabularyContext);
  if (value === null) throw new Error('useVocabulary must be used inside VocabularyProvider');
  return value;
}
