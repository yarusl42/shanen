import { normalizeSpelling } from '../spelling';

const same = (a: string, b: string) => normalizeSpelling(a) === normalizeSpelling(b);

it.each([
  ['niqqud', 'כֶּלֶב', 'כלב'],
  ['decomposed and precomposed letters', '\uFB2Aלום', 'ש\u05C1לום'],
  ['spacing', '  בית   ספר ', 'בית ספר'],
  ['sentence punctuation', 'מה שלומך היום?', 'מה, שלומך היום'],
  ['maqaf, hyphen and space', 'תל־אביב', 'תל-אביב'],
  ['a hyphen left out', 'תל-אביב', 'תל אביב'],
  ['quotation marks around a word', '"שלום"', "'שלום'"],
  ['kinds of geresh', "ג'ירפה", 'ג׳ירפה'],
  ['a geresh at the end', "סנדוויץ'", 'סנדוויץ׳'],
  ['kinds of gershayim', 'צה"ל', 'צה״ל'],
  ['invisible direction marks', '\u200Fכלב\u200E', 'כלב'],
  ['mixed directions', 'שלחתי SMS!', 'שלחתי sms'],
])('ignores %s', (_case, a, b) => expect(same(a, b)).toBe(true));

it.each([
  ['words that sound the same', 'עם', 'אם'],
  ['letters that sound the same', 'כלב', 'קלב'],
  ['a final and a medial letter', 'שלום', 'שלומ'],
  ['full and defective spelling', 'שולחן', 'שלחן'],
  ['a missing geresh', "ג'ירפה", 'גירפה'],
  ['a missing word', 'בית ספר', 'בית'],
  ['joined words', 'בית ספר', 'ביתספר'],
  ['a small typing mistake', 'חתול', 'חתל'],
])('keeps %s apart', (_case, a, b) => expect(same(a, b)).toBe(false));
