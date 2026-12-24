import type { ReviewState } from '@/db/schema';

import { TRAINING_MODES } from './modes';
import { MAX_STAGE } from './scheduler';

/**
 * Average stage over all modes, from 0 to 1. Modes without a review count as stage 0. Only for
 * display: scheduling always uses the stage of a single mode.
 */
export function getMastery(progress: Pick<ReviewState, 'mode' | 'stage'>[]): number {
  const total = TRAINING_MODES.reduce(
    (sum, { id }) => sum + (progress.find(({ mode }) => mode === id)?.stage ?? 0),
    0
  );
  return total / (TRAINING_MODES.length * MAX_STAGE);
}
