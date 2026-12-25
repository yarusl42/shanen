import { useState } from 'react';

import { useDatabase } from '@/db/database-provider';
import { getSetting, setSetting } from '@/db/settings';

const SIZES = { min: 14, max: 40, step: 2, initial: 20 };

/** The size of the text in the reader and in transcripts, which is remembered. */
export function useFontSize() {
  const db = useDatabase();
  const [value, setValue] = useState(() => {
    const saved = Number(getSetting(db, 'readerFontSize'));
    return saved >= SIZES.min && saved <= SIZES.max ? saved : SIZES.initial;
  });
  const change = (difference: number) => {
    const next = Math.min(SIZES.max, Math.max(SIZES.min, value + difference));
    setValue(next);
    setSetting(db, 'readerFontSize', String(next));
  };
  return {
    value,
    canShrink: value > SIZES.min,
    canGrow: value < SIZES.max,
    shrink: () => change(-SIZES.step),
    grow: () => change(SIZES.step),
  };
}
