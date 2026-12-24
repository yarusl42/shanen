import type { VocabularyEntry } from '@/db/schema';

type Pair = Pick<VocabularyEntry, 'hebrewNormalized' | 'englishNormalized'>;

export type DuplicateCheck<T extends Pair> =
  | { kind: 'none' }
  /** The same pair is already saved, so saving again is not allowed. */
  | { kind: 'exact'; entry: T }
  /** Only one side matches (e.g. a homograph), so saving requires confirmation. */
  | { kind: 'partial'; entries: T[] };

/** `others` must not contain the entry being edited. */
export function checkDuplicates<T extends Pair>(candidate: Pair, others: T[]): DuplicateCheck<T> {
  const matches = others.filter(
    (other) =>
      other.hebrewNormalized === candidate.hebrewNormalized ||
      other.englishNormalized === candidate.englishNormalized
  );
  const exact = matches.find(
    (other) =>
      other.hebrewNormalized === candidate.hebrewNormalized &&
      other.englishNormalized === candidate.englishNormalized
  );
  if (exact) return { kind: 'exact', entry: exact };
  if (matches.length > 0) return { kind: 'partial', entries: matches };
  return { kind: 'none' };
}
