import { detectLanguage, normalizeText } from '../text';

describe('normalizeText', () => {
  it('strips niqqud and cantillation but keeps letters', () => {
    expect(normalizeText('שָׁלוֹם')).toBe('שלום');
    expect(normalizeText('בְּרֵאשִׁ֖ית')).toBe('בראשית');
  });

  it('treats precomposed presentation forms like letter + mark', () => {
    expect(normalizeText('\uFB2Aלום')).toBe('שלום');
  });

  it('keeps final letters, maqaf and geresh distinct', () => {
    expect(normalizeText('בית־ספר')).toBe('בית־ספר');
    expect(normalizeText('ג׳ירפה')).toBe('ג׳ירפה');
    expect(normalizeText('כן')).not.toBe(normalizeText('כנ'));
  });

  it('trims, collapses whitespace and folds case', () => {
    expect(normalizeText('  Good\n  Morning\u00A0Sir ')).toBe('good morning sir');
  });

  it('composes to NFC', () => {
    expect(normalizeText('cafe\u0301')).toBe('caf\u00E9');
  });

  it('drops invisible bidi characters', () => {
    expect(normalizeText('\u200Fשלום\u200E')).toBe('שלום');
  });

  it('is empty for text with nothing visible to match', () => {
    expect(normalizeText(' \u05B8\u200F ')).toBe('');
  });
});

describe('detectLanguage', () => {
  it.each([
    ['שלום', 'hebrew'],
    ['שָׁלוֹם 123!', 'hebrew'],
    ['good morning', 'english'],
    ['café', 'english'],
    ['SMS הודעת', null],
    ['123', null],
    ['', null],
  ])('%s -> %s', (text, expected) => {
    expect(detectLanguage(text)).toBe(expected);
  });
});
