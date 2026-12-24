import { checkDuplicates } from '../duplicates';

const pair = (hebrewNormalized: string, englishNormalized: string) => ({
  hebrewNormalized,
  englishNormalized,
});

describe('checkDuplicates', () => {
  it('finds nothing among unrelated entries', () => {
    expect(checkDuplicates(pair('ספר', 'book'), [pair('בית', 'house')])).toEqual({ kind: 'none' });
  });

  it('reports a partial match when one side matches', () => {
    const homograph = pair('ספר', 'barber');
    const synonym = pair('כרך', 'book');
    expect(checkDuplicates(pair('ספר', 'book'), [homograph, synonym])).toEqual({
      kind: 'partial',
      entries: [homograph, synonym],
    });
  });

  it('prefers the exact pair over partial matches', () => {
    const exact = pair('ספר', 'book');
    expect(checkDuplicates(pair('ספר', 'book'), [pair('ספר', 'barber'), exact])).toEqual({
      kind: 'exact',
      entry: exact,
    });
  });

  it('does not combine two partial matches into an exact one', () => {
    const others = [pair('ספר', 'barber'), pair('כרך', 'book')];
    expect(checkDuplicates(pair('ספר', 'book'), others).kind).toBe('partial');
  });
});
