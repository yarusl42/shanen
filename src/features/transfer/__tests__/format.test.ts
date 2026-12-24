import {
  checkFileSize,
  decodeFile,
  exportFileName,
  MAX_ENTRIES,
  MAX_FILE_BYTES,
  MAX_TEXT_LENGTH,
  parseDictionaryFile,
  serializeDictionary,
} from '../format';

const file = (entries: unknown, rest = {}) =>
  JSON.stringify({ format: 'hebrew-english-dictionary', schemaVersion: 1, entries, ...rest });

describe('serializeDictionary', () => {
  it('writes only the documented fields', () => {
    const entry = {
      id: 'secret-id',
      dictionaryId: 'secret-dictionary',
      hebrew: 'סֵפֶר',
      english: 'book',
      hebrewNormalized: 'ספר',
      englishNormalized: 'book',
      exampleHebrew: 'קראתי ספר.',
      exampleEnglish: null,
      niqqud: 'סֵפֶר',
      niqqudOrigin: 'generated' as const,
      niqqudSource: 'סֵפֶר',
      niqqudVersion: 'x',
      phonetic: 'séfer',
      phoneticOrigin: 'manual' as const,
      phoneticSource: 'סֵפֶר',
      phoneticVersion: null,
      createdAt: 1,
      updatedAt: 1,
    };
    expect(JSON.parse(serializeDictionary('שלי', [entry], new Date(0)))).toEqual({
      format: 'hebrew-english-dictionary',
      schemaVersion: 1,
      exportedAt: '1970-01-01T00:00:00.000Z',
      dictionaryName: 'שלי',
      entries: [{ hebrew: 'סֵפֶר', english: 'book', exampleHebrew: 'קראתי ספר.', phonetic: 'séfer' }],
    });
  });
});

describe('parseDictionaryFile', () => {
  it.each([
    ['broken JSON', '{"format":', 'not valid JSON'],
    ['an array', '[]', 'not a dictionary'],
    ['null', 'null', 'not a dictionary'],
    ['another format', '{"format":"other","schemaVersion":1,"entries":[]}', 'not a dictionary'],
    ['a newer version', file([], { schemaVersion: 2 }), 'newer version'],
    ['a malformed version', file([], { schemaVersion: '1' }), 'unsupported'],
    ['entries that are not a list', file({}), 'no list'],
    ['too many entries', file(Array(MAX_ENTRIES + 1).fill(0)), 'limit'],
  ])('rejects %s', (_case, text, message) => {
    expect(() => parseDictionaryFile(text)).toThrow(message);
  });

  it('keeps valid entries and reports the others by position', () => {
    const { valid, invalid } = parseDictionaryFile(
      file([
        { hebrew: 'ספר', english: 'book', id: 'x', __proto__: { a: 1 }, exampleEnglish: null },
        'text',
        { hebrew: ' \u05B8', english: 'blank' },
        { hebrew: 'בית', english: 5 },
        {},
        { hebrew: 'א'.repeat(MAX_TEXT_LENGTH + 1), english: 'long' },
        { hebrew: 'א\0', english: 'nul' },
        { hebrew: 'בית', english: 'house' },
      ])
    );
    expect(valid).toEqual([
      {
        position: 1,
        draft: { hebrew: 'ספר', english: 'book', exampleHebrew: '', exampleEnglish: '' },
      },
      {
        position: 8,
        draft: { hebrew: 'בית', english: 'house', exampleHebrew: '', exampleEnglish: '' },
      },
    ]);
    expect(invalid).toEqual([
      { position: 2, reason: 'Not an entry.' },
      { position: 3, reason: 'Hebrew is missing.' },
      { position: 4, reason: '“english” is not text.' },
      { position: 5, reason: 'Hebrew and English are missing.' },
      { position: 6, reason: '“hebrew” is too long.' },
      { position: 7, reason: '“hebrew” contains an invalid character.' },
    ]);
  });
});

describe('file contents', () => {
  it('decodes UTF-8, with or without a byte order mark', () => {
    expect(decodeFile(new TextEncoder().encode('\uFEFFשלום'))).toBe('שלום');
  });

  it('rejects other encodings and oversized files', () => {
    expect(() => decodeFile(new Uint8Array([0xf9, 0xec, 0xe5, 0xed]))).toThrow('not UTF-8');
    expect(() => checkFileSize(MAX_FILE_BYTES)).not.toThrow();
    expect(() => checkFileSize(MAX_FILE_BYTES + 1)).toThrow('larger than 10 MB');
  });
});

describe('exportFileName', () => {
  const date = new Date(2026, 0, 5);
  it.each([
    ['מילים שלי', 'מילים שלי 2026-01-05.json'],
    ['a/b: "c"', 'a b c 2026-01-05.json'],
    ['../..', 'Dictionary 2026-01-05.json'],
  ])('%s -> %s', (name, expected) => {
    expect(exportFileName(name, date)).toBe(expected);
  });
});
