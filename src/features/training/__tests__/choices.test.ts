import { createChoicePool, getMeanings } from '../choices';

const word = (hebrewNormalized: string, english: string, dictionaryId = 'A') => ({
  id: `${dictionaryId}:${hebrewNormalized}:${english}`,
  dictionaryId,
  hebrewNormalized,
  english,
});
const DOG = word('כלב', 'Dog');
const ANIMALS = [DOG, word('חתול', 'Cat'), word('סוס', 'Horse'), word('דג', 'Fish'), word('ציפור', 'Bird')];

/** A repeatable random sequence. */
function sequence(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}
const labels = (choices: { label: string }[] | null) => choices?.map(({ label }) => label).sort();

describe('getMeanings', () => {
  it.each([
    ['(to) Run; a jog', ['run', 'jog']],
    ['To run', ['run']],
    ['The dog.', ['dog']],
    ['you (m.)', ['you']],
    ['big / large', ['big', 'large']],
    ['?', ['?']],
  ])('%s', (english, expected) => {
    expect(getMeanings(english)).toEqual(expected);
  });
});

describe('pick', () => {
  it('offers four different choices with one correct answer, in changing order', () => {
    const pool = createChoicePool(ANIMALS, ['A']);
    const positions = new Set<number>();
    const random = sequence(7);
    for (let i = 0; i < 60; i++) {
      const choices = pool.pick(DOG.id, random)!;
      expect(new Set(choices.map(({ label }) => label)).size).toBe(4);
      expect(choices.filter(({ id }) => id === DOG.id)).toHaveLength(1);
      positions.add(choices.findIndex(({ id }) => id === DOG.id));
    }
    expect([...positions].sort()).toEqual([0, 1, 2, 3]);
  });

  it('never offers another accepted translation, even one from a dictionary not chosen', () => {
    const book = word('ספר', 'Book');
    const entries = [
      book,
      word('ספר', 'Barber'),
      word('ספר', 'Volume', 'B'),
      word('כרך', 'volume, tome'),
      word('חוברת', 'a book'),
      word('עט', 'Pen'),
    ];
    const pool = createChoicePool(entries, ['A']);
    expect(labels(pool.pick(book.id, sequence(1)))).toEqual(['Book', 'Pen']);
  });

  it('does not repeat a wrong answer in other words', () => {
    const entries = [DOG, word('גדול', 'big'), word('ענק', 'Big, huge'), word('עצום', 'huge')];
    const pool = createChoicePool(entries, ['A']);
    for (let seed = 1; seed < 20; seed++) {
      const picked = labels(pool.pick(DOG.id, sequence(seed)))!;
      expect(picked.includes('Big, huge') ? picked : ['Big, huge', 'Dog']).toEqual(['Big, huge', 'Dog']);
    }
  });

  it('takes wrong answers only from the chosen dictionaries', () => {
    const entries = [DOG, word('חתול', 'Cat'), word('סוס', 'Horse', 'B')];
    expect(labels(createChoicePool(entries, ['A']).pick(DOG.id, sequence(1)))).toEqual(['Cat', 'Dog']);
    expect(labels(createChoicePool(entries, ['A', 'B']).pick(DOG.id, sequence(1)))).toHaveLength(3);
  });

  it('prefers wrong answers of a similar form', () => {
    const run = word('לרוץ', 'to run');
    const verbs = [word('לשיר', 'to sing'), word('ללכת', 'to walk'), word('לישון', 'to sleep')];
    const pool = createChoicePool([run, ...ANIMALS, ...verbs, word('מה', 'What is the time now?')], ['A']);
    expect(labels(pool.pick(run.id, sequence(3)))).toEqual(['to run', 'to sing', 'to sleep', 'to walk']);
  });

  it('gives nothing without a fair wrong answer', () => {
    const pool = createChoicePool([DOG, word('כלב', 'Hound'), word('כלבלב', 'dog')], ['A']);
    expect(pool.canAsk(DOG.id)).toBe(false);
    expect(pool.pick(DOG.id, sequence(1))).toBeNull();
    expect(createChoicePool([DOG, ANIMALS[1]], ['A']).canAsk(DOG.id)).toBe(true);
  });
});

describe('restore', () => {
  const ids = [ANIMALS[1].id, DOG.id];
  it('keeps the order, and rejects choices that are gone or became unfair', () => {
    expect(createChoicePool(ANIMALS, ['A']).restore(DOG.id, ids)?.map(({ id }) => id)).toEqual(ids);
    expect(createChoicePool([DOG], ['A']).restore(DOG.id, ids)).toBeNull();
    const edited = [DOG, { ...ANIMALS[1], english: 'dog' }];
    expect(createChoicePool(edited, ['A']).restore(DOG.id, ids)).toBeNull();
  });
});
