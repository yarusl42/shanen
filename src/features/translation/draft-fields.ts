import type { VocabularyDraft } from '@/features/vocabulary/repository';
import type { Language } from '@/features/vocabulary/text';
import { normalizeText } from '@/features/vocabulary/text';

type Field = keyof VocabularyDraft;

const SOURCES: Record<Field, { field: Field; language: Language }> = {
  hebrew: { field: 'english', language: 'english' },
  english: { field: 'hebrew', language: 'hebrew' },
  exampleHebrew: { field: 'exampleEnglish', language: 'english' },
  exampleEnglish: { field: 'exampleHebrew', language: 'hebrew' },
};

/** The field, and its language, that a target field is translated from. */
export const sourceOf = (target: Field) => SOURCES[target];

/**
 * Words can be retranslated (after confirmation when that replaces text). Examples are only
 * translated into an empty field, so one written by hand is never replaced.
 */
export function canTranslateInto(draft: VocabularyDraft, target: Field): boolean {
  if (!normalizeText(draft[SOURCES[target].field])) return false;
  const isExample = target === 'exampleHebrew' || target === 'exampleEnglish';
  return !isExample || !draft[target].trim();
}
