import { randomUUID } from 'expo-crypto';
import { createContext, use, useMemo, useState, type PropsWithChildren } from 'react';

import { useDatabase } from '@/db/database-provider';

import { createDictionaryRepository, type DictionaryRepository } from './repository';

type DictionaryContextValue = Pick<
  DictionaryRepository,
  'list' | 'create' | 'rename' | 'remove'
> & {
  active: { id: string; name: string };
  select: (id: string) => void;
};

const DictionaryContext = createContext<DictionaryContextValue | null>(null);

/** Tracks the active dictionary and keeps it valid after every change to the dictionaries. */
export function DictionaryProvider({ children }: PropsWithChildren) {
  const db = useDatabase();
  const repository = useMemo(() => createDictionaryRepository(db, { newId: randomUUID }), [db]);
  const [active, setActive] = useState(() => repository.getActive());

  const value = useMemo((): DictionaryContextValue => {
    const refresh = () => setActive(repository.getActive());
    return {
      active,
      list: repository.list,
      select(id) {
        repository.setActive(id);
        refresh();
      },
      create: repository.create,
      rename(id, name) {
        const result = repository.rename(id, name);
        refresh();
        return result;
      },
      remove(id) {
        const result = repository.remove(id);
        refresh();
        return result;
      },
    };
  }, [repository, active]);

  return <DictionaryContext value={value}>{children}</DictionaryContext>;
}

export function useDictionaries(): DictionaryContextValue {
  const value = use(DictionaryContext);
  if (value === null) throw new Error('useDictionaries must be used inside DictionaryProvider');
  return value;
}
