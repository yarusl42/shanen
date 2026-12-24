import type { VocabularyEntry } from '@/db/schema';

import { normalizeText } from './text';

/** Niqqud or pronunciation of a word, generated on the device or written by the user. */
export type WordForm = {
  value: string;
  origin: 'generated' | 'manual';
  /** The Hebrew text the form belongs to. */
  source: string;
  /** What generated it. Null for a manual form. */
  version: string | null;
};

export type FormName = 'niqqud' | 'phonetic';

export type WordForms = Record<FormName, WordForm | null>;

export const NO_FORMS: WordForms = { niqqud: null, phonetic: null };

type FormColumns = Pick<
  VocabularyEntry,
  | 'niqqud'
  | 'niqqudOrigin'
  | 'niqqudSource'
  | 'niqqudVersion'
  | 'phonetic'
  | 'phoneticOrigin'
  | 'phoneticSource'
  | 'phoneticVersion'
>;

export function formsOf(entry: FormColumns): WordForms {
  const form = (
    value: string | null,
    origin: WordForm['origin'] | null,
    source: string | null,
    version: string | null
  ) => (value === null || origin === null ? null : { value, origin, source: source ?? '', version });
  return {
    niqqud: form(entry.niqqud, entry.niqqudOrigin, entry.niqqudSource, entry.niqqudVersion),
    phonetic: form(entry.phonetic, entry.phoneticOrigin, entry.phoneticSource, entry.phoneticVersion),
  };
}

/** True when the Hebrew text has changed since. Spacing, case and vowel points do not count. */
export function isStale(form: WordForm, hebrew: string): boolean {
  return normalizeText(form.source) !== normalizeText(hebrew);
}

/** The text to show with a word: never a form of an earlier spelling. */
export function currentValue(form: WordForm | null, hebrew: string): string | null {
  return form !== null && !isStale(form, hebrew) ? form.value : null;
}

/**
 * What to save. A generated form of an earlier spelling is dropped, since it can be generated
 * again. A manual one is kept, marked as stale by its source, until the user decides about it.
 */
function toSavedForm(form: WordForm | null, hebrew: string): WordForm | null {
  if (form === null || !normalizeText(form.value)) return null;
  if (form.origin === 'generated' && isStale(form, hebrew)) return null;
  // Typed before there was any Hebrew text: it was meant for the text that is saved now.
  const source = form.source.trim() || hebrew;
  return { ...form, value: form.value.trim(), source };
}

export function toFormColumns(forms: WordForms, hebrew: string): FormColumns {
  const niqqud = toSavedForm(forms.niqqud, hebrew);
  const phonetic = toSavedForm(forms.phonetic, hebrew);
  return {
    niqqud: niqqud?.value ?? null,
    niqqudOrigin: niqqud?.origin ?? null,
    niqqudSource: niqqud?.source ?? null,
    niqqudVersion: niqqud?.version ?? null,
    phonetic: phonetic?.value ?? null,
    phoneticOrigin: phonetic?.origin ?? null,
    phoneticSource: phonetic?.source ?? null,
    phoneticVersion: phonetic?.version ?? null,
  };
}
