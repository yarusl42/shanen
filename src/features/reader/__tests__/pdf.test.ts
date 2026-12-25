import { ImportCancelled } from '../model';
import { importPdf, listPages, openPdf } from '../pdf/import-pdf';
import { layoutPage } from '../pdf/layout';
import type { NativePdf, PageContent } from '../pdf/native';

import english from './fixtures/pdf-english.json';
import quartz from './fixtures/pdf-hebrew-quartz.json';
import hebrew from './fixtures/pdf-hebrew.json';

const EMPTY: PageContent = { width: 595, height: 842, rotation: 0, text: '', boxes: [], sizes: [], ink: [] };
/** A picture that covers a good part of the page. */
const SCAN: PageContent = { ...EMPTY, ink: Array.from({ length: 80 }, (_, row) => (row % 2 ? ' ' : '# ').repeat(30).slice(0, 60)) };

function makeNative(pages: (PageContent | Error)[]) {
  const native = {
    getPageCount: jest.fn(async () => pages.length),
    readPage: jest.fn(async (_: string, index: number) => {
      const page = pages[index];
      if (page instanceof Error) throw page;
      return JSON.stringify(page);
    }),
    closeDocument: jest.fn(async () => {}),
  };
  return native as typeof native & NativePdf;
}
const all = (pages: unknown[]) => ({ from: 1, to: pages.length });
const run = (pages: (PageContent | Error)[], range = all(pages)) =>
  importPdf(makeNative(pages), '/x', 'my_file.pdf', pages.length, range);

describe('the text of a page', () => {
  const text = (page: unknown) => layoutPage(page as PageContent).blocks.map((block) => block.text);

  it('puts Hebrew into logical order, with English, numbers, brackets and niqqud in place', () => {
    const blocks = text(hebrew[0]);
    expect(blocks[0]).toBe('הטיול לירושלים');
    expect(blocks[1]).toBe(
      'בשנת 1998 נסעה משפחת כהן (אבא, אמא ושני ילדים) לירושלים. הנסיעה ארכה 2.5 שעות, כי היו פקקים בכביש מספר 1.'
    );
    expect(blocks[2]).toBe(
      'דנה שאלה: "מתי נגיע?" ואמא ענתה שבעוד 15 דקות. הם שמעו את השיר Yellow Submarine של The Beatles ברדיו, ואחר כך חדשות. בָּעֶרֶב הֵם אָכְלוּ פָלָאפֶל בַּשּׁוּק וְשָׁתוּ מִיץ. המחיר היה 45% פחות מאשר בתל־אביב!'
    );
    expect(layoutPage(hebrew[0] as PageContent).blocks.every(({ direction }) => direction === 'rtl')).toBe(true);
  });
  it('reads the right column first in Hebrew and the left one in English', () => {
    expect(text(hebrew[0]).slice(3).map((block) => block.split(' ')[0])).toEqual(['העיר', 'בבוקר', 'לפני']);
    const blocks = text(english[0]);
    expect(blocks.findIndex((block) => block.startsWith('On the left side'))).toBeLessThan(
      blocks.findIndex((block) => block.startsWith('On the right side'))
    );
    expect(layoutPage(english[0] as PageContent).complex).toBe(true);
  });
  it('does the same for files from another program', () => {
    expect(text(quartz[0])).toEqual([
      'מכתב מהים',
      'בשנת 1998 נסעה משפחת כהן (אבא, אמא ושני ילדים) לירושלים. הנסיעה ארכה 2.5 שעות, כי היו פקקים בכביש מספר 1.',
      'הם שמעו את השיר Yellow Submarine של The Beatles ברדיו, ואחר כך חדשות.',
      'בָּעֶרֶב הֵם אָכְלוּ פָלָאפֶל בַּשּׁוּק וְשָׁתוּ מִיץ.',
    ]);
  });
  it('tells empty pages from pictures of text', () => {
    expect(layoutPage(EMPTY)).toMatchObject({ status: 'blank', blocks: [] });
    expect(layoutPage(SCAN)).toMatchObject({ status: 'missing', blocks: [] });
  });
});

describe('importPdf', () => {
  it('leaves out running titles and page numbers', async () => {
    const { title, blocks, warnings, pages } = await run(english as PageContent[]);
    expect(title).toBe('my file');
    expect(blocks.map(({ text }) => text)).not.toContain('THE LIGHTHOUSE KEEPER');
    expect(blocks.some(({ text }) => /^\d+$/.test(text))).toBe(false);
    expect(blocks.at(-1)).toMatchObject({ id: 'p3b1', section: 3, text: 'In the morning the boat was gone.', source: 'page 3' });
    expect(pages).toEqual([1, 2, 3].map((page) => ({ page, status: 'text' })));
    expect(warnings).toEqual([
      'Page 1: columns or a table. Check the order of the text.',
      '6 repeated headers, footers or page numbers were left out.',
    ]);
  });

  it('says which pages have no text or could not be read, in the text too', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const [first, second] = hebrew as PageContent[];
    const { blocks, warnings, pages } = await run([second, SCAN, SCAN, EMPTY, new Error('bad'), first]);
    expect(pages.map(({ status }) => status)).toEqual(['text', 'missing', 'missing', 'blank', 'missing', 'text']);
    expect(blocks.filter(({ kind }) => kind === 'notice').map(({ section }) => section)).toEqual([2, 3, 5]);
    expect(warnings).toContain('Pages 2–3 and 5: no readable text, probably scanned.');
    expect(warnings).toContain('Page 5: could not be read.');
  });

  it('imports only the chosen pages, and keeps their numbers', async () => {
    const native = makeNative(english as PageContent[]);
    const result = await importPdf(native, '/x', 'a.pdf', 3, { from: 2, to: 2 });
    expect(native.readPage.mock.calls).toEqual([['/x', 1]]);
    expect(result.pages).toEqual([{ page: 2, status: 'text' }]);
    expect(result.warnings[0]).toBe('Only pages 2–2 of 3 were imported.');
    await expect(importPdf(native, '/x', 'a.pdf', 9000, { from: 1, to: 9000 })).rejects.toThrow('at most 2000');
  });

  it('stops when cancelled, and closes the file', async () => {
    const native = makeNative(Array(5).fill(hebrew[1]));
    const controller = new AbortController();
    const result = importPdf(native, '/x', 'a.pdf', 5, { from: 1, to: 5 }, {
      signal: controller.signal,
      onProgress: (done) => done === 2 && controller.abort(),
    });
    await expect(result).rejects.toThrow(ImportCancelled);
    expect(native.readPage).toHaveBeenCalledTimes(3);
    expect(native.closeDocument).toHaveBeenCalled();
  });
});

describe('openPdf', () => {
  const failing = (code: string) =>
    ({ getPageCount: async () => { throw Object.assign(new Error(), { code }); } }) as unknown as NativePdf;
  it('explains what is wrong with a file', async () => {
    await expect(openPdf(null, '/x', 1)).rejects.toThrow('this build');
    await expect(openPdf(makeNative([]), '/x', 1)).rejects.toThrow('no pages');
    await expect(openPdf(makeNative([EMPTY]), '/x', 400 * 1024 * 1024)).rejects.toThrow('larger than 300 MB');
    await expect(openPdf(failing('ERR_PASSWORD'), '/x', 1)).rejects.toThrow('password');
    await expect(openPdf(failing('ERR_PDF'), '/x', 1)).rejects.toThrow('damaged');
    expect(await openPdf(makeNative([EMPTY]), '/x', 1)).toBe(1);
  });
});

it.each([[[], ''], [[3], '3'], [[3, 5], '3 and 5'], [[3, 5, 8, 9, 10], '3, 5 and 8–10']])('lists pages %j', (pages, expected) =>
  expect(listPages(pages)).toBe(expected)
);
