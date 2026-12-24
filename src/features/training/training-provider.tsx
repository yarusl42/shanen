import { randomUUID } from 'expo-crypto';
import { createContext, use, useMemo, type PropsWithChildren } from 'react';

import { useDatabase } from '@/db/database-provider';

import { createTrainingRepository, type TrainingRepository } from './repository';

const TrainingContext = createContext<TrainingRepository | null>(null);

export function TrainingProvider({ children }: PropsWithChildren) {
  const db = useDatabase();
  const repository = useMemo(() => createTrainingRepository(db, { newId: randomUUID }), [db]);
  return <TrainingContext value={repository}>{children}</TrainingContext>;
}

export function useTraining(): TrainingRepository {
  const value = use(TrainingContext);
  if (value === null) throw new Error('useTraining must be used inside TrainingProvider');
  return value;
}
