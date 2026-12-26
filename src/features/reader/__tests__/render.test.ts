import { analyze } from '@/features/phonetics/analysis';

import { finishBlocks } from '../model';
import { AlignmentError, createMarks, groupBySentence } from '../niqqud';
import { parseMessage } from '../page/bridge';
import { buildPage } from '../page/page';
import { marksByBlock, niqqudState, resolveSelection, selectedText, surroundingSentence, toChunks, toPageBlock } from '../render';
import { tokenize } from '../tokens';

const blocks = finishBlocks(1, [
  { kind: 'paragraph', text: 'הילד קרא ספר. הספר טוב.', styles: [{ start: 6, end: 11, style: 'bold' }] },
  { kind: 'paragraph', text: 'Hello שָׁלוֹם, world!' },
  { kind: 'image', text: '' },
  { kind: 'paragraph', text: 'סוף הסיפור' },
]);
const select = (start: [string, number], end: [string, number]) =>
  resolveSelection(blocks, { start: { block: start[0], word: start[1] }, end: { block: end[0], word: end[1] } });

describe('page blocks', () => {
  it('lose nothing, and split styled words without changing their number', () => {
    const page = toPageBlock(blocks[0]);
    expect(page.pieces.map(({ t }) => t).join('')).toBe(blocks[0].text);
    expect(page.pieces.slice(2, 5)).toEqual([{ t: 'ק', w: 1 }, { t: 'רא', w: 1, b: 1 }, { t: ' ', b: 1 }]);
  });
  it('show niqqud only on the word it was made for', () => {
    const mark = { blockId: 's1b1', token: 2, original: 'ספר', value: 'סֵפֶר' };
    const show = (original: string) =>
      toPageBlock(blocks[0], marksByBlock([{ ...mark, original }]).get('s1b1')).pieces.map(({ t }) => t).join('');
    expect(show('ספר')).toContain('סֵפֶר');
    expect(show('אחר')).toBe(blocks[0].text);
  });
  it('are loaded in chunks of limited size', () => {
    const outline = Array.from({ length: 100 }, (_, index) => ({ id: `b${index}`, section: 1, direction: 'rtl' as const, length: index === 50 ? 9000 : 500 }));
    const chunks = toChunks(outline);
    expect(chunks.flatMap(({ ids }) => ids)).toEqual(outline.map(({ id }) => id));
    chunks.forEach(({ ids, length }) => expect(length <= 3000 || ids.length === 1).toBe(true));
  });
});

describe('selection', () => {
  it('takes the exact text between two words', () => {
    expect(selectedText(select(['s1b1', 1], ['s1b1', 3])!)).toBe('קרא ספר. הספר');
    expect(selectedText(select(['s1b1', 4], ['s1b4', 0])!)).toBe('טוב\nHello שָׁלוֹם, world\nסוף');
  });
  it('copies added niqqud as displayed', () => {
    const marks = marksByBlock([{ blockId: 's1b1', token: 2, original: 'ספר', value: 'סֵפֶר' }]);
    expect(selectedText(select(['s1b1', 1], ['s1b1', 2])!, marks)).toBe('קרא סֵפֶר');
  });
  it.each([
    [['s1b1', 9], ['s1b1', 9]],
    [['s1b1', 0], ['s1b1', 99]],
    [['s1b2', 0], ['s1b1', 0]],
    [['s1b1', 3], ['s1b1', 1]],
    [['x', 0], ['s1b1', 0]],
  ] as [[string, number], [string, number]][])('refuses places that do not exist: %j %j', (start, end) => {
    expect(select(start, end)).toBeNull();
  });
  it('knows the sentence around a word, but not of several paragraphs', () => {
    expect(surroundingSentence(select(['s1b1', 2], ['s1b1', 2])!)).toBe('הילד קרא ספר.');
    expect(surroundingSentence(select(['s1b1', 0], ['s1b4', 0])!)).toBeNull();
  });
});

describe('niqqud of a selection', () => {
  const none = marksByBlock([]);
  const signal = new AbortController().signal;
  /** Puts a patah under every letter, like a very bad model. */
  const phonetics = {
    analyze: jest.fn(async (text: string): ReturnType<typeof analyzeText> => analyzeText(text)),
  };
  async function analyzeText(text: string) {
    const words = tokenize(text).map(({ start, end, text: word }) => ({
      start, end, niqqud: word.replace(/[א-ת]/g, '$&\u05B7'),
    }));
    return { words } as unknown as ReturnType<typeof analyze>;
  }

  it('marks the unvocalized Hebrew words only', async () => {
    const parts = select(['s1b1', 4], ['s1b4', 0])!;
    const state = niqqudState(parts, none);
    expect(state).toMatchObject({ possible: true, active: false });
    const marks = await createMarks(state, phonetics, signal);
    expect(marks.map(({ blockId, token, original }) => [blockId, token, original])).toEqual([
      ['s1b1', 4, 'טוב'],
      ['s1b4', 0, 'סוף'],
    ]);
    expect(phonetics.analyze).toHaveBeenCalledWith('הספר טוב.', { signal });
    expect(niqqudState(parts, marksByBlock(marks)).active).toBe(true);
    // One more word without niqqud: the button adds again, and leaves the others as they are.
    const more = niqqudState(select(['s1b1', 3], ['s1b4', 0])!, marksByBlock(marks));
    expect(more.active).toBe(false);
    expect((await createMarks(more, phonetics, signal)).map(({ token }) => token)).toEqual([3]);
  });

  it('has nothing to do for words with niqqud and for English', () => {
    expect(niqqudState(select(['s1b2', 0], ['s1b2', 0])!, none)).toMatchObject({ possible: false, targets: [] });
    expect(niqqudState(select(['s1b2', 1], ['s1b2', 1])!, none)).toMatchObject({ possible: true, targets: [], active: false });
  });

  it('refuses results that change letters', async () => {
    const wrong = { analyze: async () => ({ words: [{ start: 0, end: 3, niqqud: 'סוֹד' }] }) as never };
    await expect(createMarks(niqqudState(select(['s1b4', 0], ['s1b4', 0])!, none), wrong, signal)).rejects.toThrow(AlignmentError);
  });

  it('reads long sentences in pieces with whole words', () => {
    const text = 'מילה '.repeat(1500).trim();
    const tokens = tokenize(text);
    const groups = groupBySentence(text, tokens);
    expect(groups.flatMap((group) => group.tokens)).toEqual(tokens);
    groups.forEach(({ start, end }) => expect(text.slice(start, end)).toMatch(/^(מילה ?)+$/));
  });
});

describe('messages of the page', () => {
  it('accepts the known ones and drops what does not belong', () => {
    expect(parseMessage('{"type":"ready","x":1}')).toEqual({ type: 'ready' });
    expect(parseMessage('{"type":"select","id":1,"start":{"block":"s1b1","word":0},"end":{"block":"s1b1","word":2,"z":1}}')).toEqual({
      type: 'select', id: 1, start: { block: 's1b1', word: 0 }, end: { block: 's1b1', word: 2 },
    });
    expect(parseMessage('{"type":"action","name":"save","id":3}')).toEqual({ type: 'action', name: 'save', id: 3 });
  });
  it.each([
    'x', 'null', '[]', '1', '{}', '{"type":"eval"}', '{"type":"need","index":-1}', '{"type":"need","index":"1"}',
    '{"type":"action","name":"delete","id":1}', '{"type":"position","block":"../x","word":0}',
    '{"type":"position","block":"a","word":-1}', '{"type":"pages","page":1}', '{"type":"select","id":1,"start":{"block":"a","word":1.5},"end":{"block":"a","word":2}}',
    `{"type":"ready","x":"${'x'.repeat(3000)}"}`,
  ])('refuses %.60s', (data) => expect(parseMessage(data)).toBeNull());

  it('cannot load anything or run other scripts', () => {
    const html = buildPage('nonce-1');
    const policy = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html)![1];
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain('img-src data:');
    expect(policy).toMatch(/script-src 'nonce-nonce-1'/);
    expect(policy).not.toMatch(/https?:|unsafe-eval|\*/);
    expect(html).not.toMatch(/innerHTML|insertAdjacentHTML|document\.write|eval\(/);
    // The script itself must parse.
    expect(() => new Function(/<script[^>]*>([\s\S]*)<\/script>/.exec(html)![1])).not.toThrow();
  });
});
