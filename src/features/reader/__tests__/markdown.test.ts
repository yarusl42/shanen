import { importMarkdown, isMarkdownName } from '../markdown';

const read = (text: string, name = 'a.md') => importMarkdown(new TextEncoder().encode(text), name);

it('knows Markdown by its name', () => {
  expect(['a.md', 'ספר.MARKDOWN', 'md.txt', 'a'].map(isMarkdownName)).toEqual([true, true, false, false]);
});

it('keeps headings, lists, quotes and emphasis, without the signs', async () => {
  const { format, title, blocks, warnings } = await read(
    '---\ntitle: x\n---\n# שלום *עולם*\n\nטקסט **חשוב**\nבשורה.\n\n1. one\n2. [two](https://a.b)\n\n> quote\n\n`code`'
  );
  expect({ format, title, warnings }).toEqual({ format: 'md', title: 'שלום עולם', warnings: [] });
  expect(blocks.map(({ kind, marker, text, direction }) => [kind, marker, text, direction])).toEqual([
    ['heading', null, 'שלום עולם', 'rtl'],
    ['paragraph', null, 'טקסט חשוב בשורה.', 'rtl'],
    ['list-item', '1.', 'one', 'ltr'],
    ['list-item', '2.', 'two', 'ltr'],
    ['quote', null, 'quote', 'ltr'],
    ['paragraph', null, 'code', 'ltr'],
  ]);
  expect(blocks[1].styles).toEqual([{ start: 5, end: 9, style: 'bold' }]);
});

it('leaves out scripts and pictures', async () => {
  const { blocks, warnings } = await read('Hi <script>bad()</script>\n\n![cat](https://a.b/c.png)');
  expect(blocks.map(({ text }) => text)).toEqual(['Hi', '[Picture: cat]']);
  expect(warnings).toEqual(['Left out: pictures.']);
});

it('refuses a file without text', async () => {
  await expect(read('\n\n')).rejects.toThrow('no text');
  await expect(importMarkdown(new Uint8Array([0xff, 0xfe, 0x41]), 'a.md')).rejects.toThrow('UTF-8');
});
