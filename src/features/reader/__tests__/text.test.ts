import { directionOf, finishBlocks, ImportCancelled, MAX_BLOCK_LENGTH, titleFromFileName } from '../model';
import { isVocalized, languageOf, sentenceAround, tokenize } from '../tokens';
import { importTxt, splitParagraphs } from '../txt';

const words = (text: string) => tokenize(text).map((token) => token.text);
const encode = (text: string) => new TextEncoder().encode(text);

describe('tokenize', () => {
  it('numbers words in logical order with their positions', () => {
    const text = 'שלום, world 12!';
    const tokens = tokenize(text);
    expect(tokens.map(({ index, text }) => [index, text])).toEqual([[0, 'שלום'], [1, 'world'], [2, '12']]);
    tokens.forEach(({ start, end, text: word }) => expect(text.slice(start, end)).toBe(word));
  });

  it('keeps quotes and apostrophes inside words only', () => {
    expect(words(`ד"ר צה״ל אמר "שלום" don't 'quoted' ג'ירפה`)).toEqual([
      'ד"ר', 'צה״ל', 'אמר', 'שלום', "don't", 'quoted', "ג'ירפה",
    ]);
    expect(words("האגר' סנדוויץ' טוב")).toEqual(['האגר', "סנדוויץ'", 'טוב']);
  });

  it('separates words at maqaf, dashes and note numbers', () => {
    expect(words('בית־ספר well-known סוף¹ א–ב')).toEqual(['בית', 'ספר', 'well', 'known', 'סוף', 'א', 'ב']);
  });

  it('keeps vowel points with their word', () => {
    expect(words('שָׁלוֹם לְכֻלָּם')).toEqual(['שָׁלוֹם', 'לְכֻלָּם']);
  });
});

describe('language and niqqud of words', () => {
  it('goes by the majority of the letters', () => {
    expect(languageOf('שלום עולם hi')).toBe('hebrew');
    expect(languageOf('the city of ירושלים')).toBe('english');
    expect(languageOf('123')).toBe('english');
  });

  it.each([['שָׁלוֹם', true], ['סֵפֶר', true], ['קלוּת', false], ['שלום', false], ['hello', false]])(
    'vocalized: %s',
    (word, expected) => expect(isVocalized(word)).toBe(expected)
  );
});

describe('sentenceAround', () => {
  const find = (text: string, word: string) => {
    const start = text.indexOf(word);
    const range = sentenceAround(text, start, start + word.length);
    return text.slice(range.start, range.end);
  };
  it('finds the sentence with its punctuation', () => {
    const text = 'הוא בא. היא שאלה: "מתי?" ואז הלכה. סוף.';
    expect(find(text, 'בא')).toBe('הוא בא.');
    expect(find(text, 'הלכה')).toBe('ואז הלכה.');
    expect(find('Mr. Smith came. He left.', 'Smith')).toBe('Mr. Smith came.');
    expect(find('בלי סימן', 'סימן')).toBe('בלי סימן');
  });
  it('covers all sentences of a longer selection', () => {
    expect(sentenceAround('A one. B two. C three.', 2, 12)).toEqual({ start: 0, end: 13 });
  });
});

describe('text files', () => {
  it('makes a paragraph of every group of lines', () => {
    expect(splitParagraphs('אחת\n\nשתיים\nשלוש\n\n\nארבע\n').map(({ text }) => text)).toEqual([
      'אחת', 'שתיים\nשלוש', 'ארבע',
    ]);
  });
  it('makes a paragraph of every line when there are no empty lines', () => {
    expect(splitParagraphs('one\ntwo\nthree').map(({ text }) => text)).toEqual(['one', 'two', 'three']);
  });
  it('joins lines broken at a fixed width, and keeps short ones apart', () => {
    const line = 'The quick brown fox jumps over the lazy dog and then runs away';
    const text = `${line}\n${line}\n${line}\nend.\n\n${line}\n${line}\nend.\n\nCHAPTER I\nThe Fox`;
    expect(splitParagraphs(text).map((block) => block.text)).toEqual([
      `${line} ${line} ${line} end.`,
      `${line} ${line} end.`,
      'CHAPTER I\nThe Fox',
    ]);
  });

  it('keeps the text, the direction of every paragraph and where it came from', async () => {
    const result = await importTxt(encode('\uFEFFשלום <b>עולם</b>\r\n\r\nHello world'), 'my_book.txt');
    expect(result.title).toBe('my book');
    expect(result.blocks).toMatchObject([
      { id: 's1b1', text: 'שלום <b>עולם</b>', direction: 'rtl', source: '0-16' },
      { id: 's1b2', text: 'Hello world', direction: 'ltr', source: '18-29' },
    ]);
  });
  it('gives the same ids again for the same file', async () => {
    const bytes = encode('אחת\n\nשתיים');
    expect(await importTxt(bytes, 'a.txt')).toEqual(await importTxt(bytes, 'a.txt'));
  });
  it.each([
    [new Uint8Array(), 'has no text'],
    [encode(' \n\n '), 'has no text'],
    [new Uint8Array([0x63, 0x61, 0x66, 0xe9]), 'not UTF-8'],
    [new Uint8Array([0xff, 0xfe, 0xe9, 0x05]), 'not UTF-8'],
    [encode('a\0b'), 'not a text file'],
    [new Uint8Array(10 * 1024 * 1024 + 1), 'larger than 10 MB'],
  ])('refuses unusable files', async (bytes, message) => {
    await expect(importTxt(bytes, 'x.txt')).rejects.toThrow(message);
  });
  it('can be cancelled', async () => {
    const controller = new AbortController();
    const result = importTxt(encode('text'), 'x.txt', controller.signal);
    controller.abort();
    await expect(result).rejects.toThrow(ImportCancelled);
  });
});

describe('finishBlocks', () => {
  it('splits very long paragraphs between sentences without losing anything', () => {
    const text = 'משפט אחד בלבד. '.repeat(1000).trim();
    const blocks = finishBlocks(1, [{ kind: 'paragraph', text, styles: [{ start: 2990, end: 3010, style: 'bold' }] }]);
    expect(blocks.length).toBeGreaterThan(4);
    expect(blocks.map((block) => block.text).join('')).toBe(text);
    blocks.forEach((block) => expect(block.text.length).toBeLessThanOrEqual(MAX_BLOCK_LENGTH));
    expect(new Set(blocks.map(({ id }) => id)).size).toBe(blocks.length);
    const styled = blocks.flatMap((block) => block.styles.map(({ start, end }) => block.text.slice(start, end)));
    expect(styled.join('')).toBe(text.slice(2990, 3010));
  });
  it('splits text without spaces too', () => {
    const text = 'א'.repeat(7000);
    expect(finishBlocks(1, [{ kind: 'paragraph', text }]).map((block) => block.text).join('')).toBe(text);
  });
  it('uses the direction of the book for text without letters', () => {
    expect(finishBlocks(1, [{ kind: 'paragraph', text: '* * *' }], { fallback: 'rtl' })[0].direction).toBe('rtl');
    expect(directionOf('123')).toBe('ltr');
  });
  it('makes titles from file names', () => {
    expect(titleFromFileName('ספר_ראשון.epub')).toBe('ספר ראשון');
    expect(titleFromFileName('v1.2 notes.txt')).toBe('v1.2 notes');
  });
});
