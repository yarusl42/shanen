import { PAGINATION, type Measured, type PagePlace, type Pagination } from '../page/pagination';

const { fill, fillBack, extend, pageOf } = new Function(`${PAGINATION}; return createPagination();`)() as Pagination;

/** Lines of 10 with 5 below the chunk. Capital letters are headings. */
const chunk = (letters: string): Measured => ({
  height: letters.length * 10 + 5,
  lines: Array.from(letters, (letter, index) => ({ top: index * 10, bottom: index * 10 + 10, heading: /[A-Z]/.test(letter) })),
});

it('fills a page over several chunks and goes on where it ended', () => {
  const chunks = [chunk('aaa'), chunk('bbb')];
  expect(fill(chunks, { c: 0, l: 0 }, 45)).toEqual({ bottom: 45, last: { c: 1, l: 0 }, next: { c: 1, l: 1 } });
  expect(fill(chunks, { c: 1, l: 1 }, 45)).toEqual({ bottom: 20, last: { c: 1, l: 2 }, next: null });
});

it('shows every line on exactly one page', () => {
  const chunks = ['aaaaaaa', '', 'Abb', 'cccccccccccccc', 'D', 'e'].map(chunk);
  for (const height of [10, 33, 50, 1000]) {
    const pages: PagePlace[] = [];
    expect(extend(chunks, pages, height)).toBe(true);
    const all = chunks.flatMap(({ lines }, c) => lines.map((_, l) => ({ c, l })));
    const shown = pages.flatMap((start, index) => {
      const from = all.findIndex(({ c, l }) => c === start.c && l === start.l);
      const { last, next } = fill(chunks, start, height)!;
      expect(next).toEqual(pages[index + 1] ?? null);
      return all.slice(from, all.findIndex(({ c, l }) => c === last.c && l === last.l) + 1);
    });
    expect(shown).toEqual(all);
    all.forEach((place) => {
      const page = pageOf(pages, place);
      expect(shown.length).toBeGreaterThan(0);
      expect(pages[page].c <= place.c).toBe(true);
    });
  }
});

it('keeps a heading with its text, unless there is nothing else', () => {
  expect(fill([chunk('aaBb')], { c: 0, l: 0 }, 30)).toMatchObject({ bottom: 20, next: { c: 0, l: 2 } });
  expect(fill([chunk('BBBb')], { c: 0, l: 0 }, 30)).toMatchObject({ bottom: 30, next: { c: 0, l: 3 } });
});

it('shows something that is taller than a page', () => {
  const picture = { height: 90, lines: [{ top: 0, bottom: 90 }] };
  expect(fill([picture, chunk('a')], { c: 0, l: 0 }, 50)).toMatchObject({ next: { c: 1, l: 0 } });
});

it('waits for chunks that are not measured, and counts on later', () => {
  const chunks: (Measured | null)[] = [chunk('aaaa'), null, chunk('b')];
  const pages: PagePlace[] = [];
  expect(fill(chunks, { c: 0, l: 1 }, 100)).toBeUndefined();
  expect(extend(chunks, pages, 20)).toBe(false);
  expect(pages).toEqual([{ c: 0, l: 0 }, { c: 0, l: 2 }]);
  chunks[1] = chunk('cc');
  expect(extend(chunks, pages, 20)).toBe(true);
  expect(pages).toHaveLength(4);
});

it('finds the page before a place', () => {
  const chunks: (Measured | null)[] = [chunk('aaaa'), chunk('bb')];
  expect(fillBack(chunks, { c: 1, l: 1 }, 35)).toEqual({ c: 0, l: 2 });
  expect(fillBack(chunks, { c: 0, l: 2 }, 35)).toEqual({ c: 0, l: 0 });
  expect(fillBack(chunks, { c: 0, l: 0 }, 35)).toBeNull();
  chunks[0] = null;
  expect(fillBack(chunks, { c: 1, l: 1 }, 35)).toBeUndefined();
});
