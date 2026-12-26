import { normalizeText } from '@/features/vocabulary/text';

import { createSavedWords } from '../saved-words';

const find = (words: [string, string][], text: string) =>
  createSavedWords(
    words.map(([hebrew, english]) => ({
      hebrewNormalized: normalizeText(hebrew),
      englishNormalized: normalizeText(english),
    }))
  )(text);

it('finds saved words in both languages, whatever their niqqud and case', () => {
  const words: [string, string][] = [['כלב', 'Dog'], ['שָׁלוֹם', 'peace']];
  expect(find(words, 'הנה כֶּלֶב, שלום כלבים')).toEqual([1, 2]);
  expect(find(words, 'A dog. PEACE! dogs')).toEqual([1, 2]);
});

it('finds phrases only as a whole', () => {
  const words: [string, string][] = [['בית ספר', 'school'], ['בוקר טוב', 'good morning']];
  expect(find(words, 'בית־ספר, בית גדול. בית ספר')).toEqual([0, 1, 4, 5]);
  expect(find(words, 'good. Morning good morning')).toEqual([2, 3]);
});

it('finds nothing in an empty dictionary or text', () => {
  expect(find([], 'שלום')).toEqual([]);
  expect(find([['כלב', 'dog']], '')).toEqual([]);
  expect(find([['כלב', '?']], '? !')).toEqual([]);
});
