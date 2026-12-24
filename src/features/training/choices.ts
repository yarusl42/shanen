import type { VocabularyEntry } from '@/db/schema';
import { normalizeText } from '@/features/vocabulary/text';

import { shuffled, type Random } from './queue';

/** The id is that of the word it translates, so the correct choice has the id of the question. */
export type AnswerChoice = { id: string; label: string };

type PoolEntry = Pick<VocabularyEntry, 'id' | 'dictionaryId' | 'hebrewNormalized' | 'english'>;

export const MAX_CHOICES = 4;

/**
 * The separate meanings in a translation, for comparing only: "(to) Run; a jog" has "run" and
 * "jog". Two translations that share a meaning must never be offered together.
 */
export function getMeanings(english: string): string[] {
  const text = normalizeText(english);
  const meanings = text
    .replace(/\([^)]*\)/g, ' ')
    .split(/[,;/|]/)
    .map((part) =>
      part
        .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
        .replace(/^(to|an?|the)\s+/, '')
        .replace(/\s+/g, ' ')
    )
    .filter((part) => part !== '');
  return meanings.length > 0 ? meanings : [text];
}

/** How unlike two translations look. Similar wrong answers are harder to rule out by their form. */
function getDistance(a: string, b: string): number {
  const words = (text: string) => text.trim().split(/\s+/).length;
  const isVerb = (text: string) => /^\(?to\)?\s/i.test(text.trim());
  return Math.min(Math.abs(words(a) - words(b)), 5) + (isVerb(a) === isVerb(b) ? 0 : 1);
}

export type ChoicePool = ReturnType<typeof createChoicePool>;

/**
 * Finds answer choices. `entries` are the words of all dictionaries: a translation saved anywhere
 * for the same Hebrew spelling, ignoring niqqud, is never offered as a wrong answer. Wrong answers
 * themselves only come from `dictionaryIds`.
 */
export function createChoicePool(entries: PoolEntry[], dictionaryIds: string[]) {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const meanings = new Map(entries.map(({ id, english }) => [id, getMeanings(english)]));
  const sources = entries.filter(({ dictionaryId }) => dictionaryIds.includes(dictionaryId));

  const accepted = new Map<string, Set<string>>();
  for (const { id, hebrewNormalized } of entries) {
    const known = accepted.get(hebrewNormalized) ?? new Set();
    for (const meaning of meanings.get(id)!) known.add(meaning);
    accepted.set(hebrewNormalized, known);
  }

  const overlaps = (id: string, taken: Set<string>) =>
    meanings.get(id)!.some((meaning) => taken.has(meaning));

  /** Takes wrong answers in the given order, leaving out unfair and repeated ones. */
  function takeWrong(question: PoolEntry, candidates: PoolEntry[]): PoolEntry[] {
    const taken = new Set(accepted.get(question.hebrewNormalized));
    const wrong: PoolEntry[] = [];
    for (const candidate of candidates) {
      if (wrong.length === MAX_CHOICES - 1) break;
      if (overlaps(candidate.id, taken)) continue;
      wrong.push(candidate);
      for (const meaning of meanings.get(candidate.id)!) taken.add(meaning);
    }
    return wrong;
  }

  const toChoice = ({ id, english }: PoolEntry): AnswerChoice => ({ id, label: english });

  return {
    /** Whether there is at least one fair wrong answer. */
    canAsk(id: string): boolean {
      const question = byId.get(id);
      if (!question) return false;
      const known = accepted.get(question.hebrewNormalized)!;
      return sources.some((source) => !overlaps(source.id, known));
    },

    /** The correct choice and up to three wrong ones, shuffled. Null without a fair wrong one. */
    pick(id: string, random: Random): AnswerChoice[] | null {
      const question = byId.get(id);
      if (!question) return null;
      const candidates = shuffled(sources, random)
        .map((entry) => ({ entry, distance: getDistance(entry.english, question.english) }))
        .sort((a, b) => a.distance - b.distance)
        .map(({ entry }) => entry);
      const wrong = takeWrong(question, candidates);
      if (wrong.length === 0) return null;
      return shuffled([question, ...wrong], random).map(toChoice);
    },

    /** The choices shown before, or null when edited or deleted words made them unfair. */
    restore(id: string, choiceIds: string[]): AnswerChoice[] | null {
      const question = byId.get(id);
      const choices = choiceIds.flatMap((choiceId) => byId.get(choiceId) ?? []);
      if (!question || !choiceIds.includes(id) || choices.length !== choiceIds.length) return null;
      const wrong = choices.filter((choice) => choice.id !== id);
      if (wrong.length === 0 || takeWrong(question, wrong).length !== wrong.length) return null;
      return choices.map(toChoice);
    },
  };
}
