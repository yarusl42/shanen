/**
 * Divides text into pages, inside the WebView. The text comes in chunks; `lines` of a chunk are its
 * unbreakable pieces from top to bottom, such as lines and pictures. A place is a chunk and a line.
 * Plain functions without the DOM, kept as source so that the page can include them; the tests run
 * them too.
 */
export type Line = { top: number; bottom: number; heading?: boolean };
export type Measured = { height: number; lines: Line[] };
export type PagePlace = { c: number; l: number };

export type Pagination = {
  isBefore(a: PagePlace, b: PagePlace): boolean;
  /**
   * The page that begins there: how tall it is and where the next one begins, null after the last.
   * Undefined while a chunk it needs is not measured.
   */
  fill(chunks: (Measured | null)[], start: PagePlace, height: number): { bottom: number; last: PagePlace; next: PagePlace | null } | undefined;
  /** Where a page begins that ends right before this place. Undefined as above, null at the start. */
  fillBack(chunks: (Measured | null)[], end: PagePlace, height: number): PagePlace | null | undefined;
  /** Adds pages to the list as far as chunks are measured. True when it is complete. */
  extend(chunks: (Measured | null)[], pages: PagePlace[], height: number): boolean;
  /** The index of the page that shows this place. */
  pageOf(pages: PagePlace[], place: PagePlace): number;
};

export const PAGINATION = String.raw`
function createPagination() {
  function isBefore(a, b) { return a.c < b.c || (a.c === b.c && a.l < b.l); }

  function fill(chunks, start, height) {
    var y = 0;
    var c = start.c;
    var l = start.l;
    var first = chunks[c] && chunks[c].lines[l];
    if (!first) return undefined;
    y = -first.top;
    var shown = [];
    var next = null;
    outer: for (; c < chunks.length; c++) {
      var chunk = chunks[c];
      if (!chunk) return undefined;
      for (; l < chunk.lines.length; l++) {
        var line = chunk.lines[l];
        // Half a pixel, since browsers round.
        if (shown.length > 0 && y + line.bottom > height + 0.5) { next = { c: c, l: l }; break outer; }
        shown.push({ c: c, l: l, bottom: y + line.bottom, heading: line.heading });
      }
      y += chunk.height;
      l = 0;
    }
    // A heading belongs with the text after it.
    if (next) {
      var keep = shown.length;
      while (keep > 0 && shown[keep - 1].heading) keep--;
      if (keep > 0 && keep < shown.length) {
        next = { c: shown[keep].c, l: shown[keep].l };
        shown.length = keep;
      }
    }
    var last = shown[shown.length - 1];
    return { bottom: last.bottom, last: { c: last.c, l: last.l }, next: next };
  }

  function fillBack(chunks, end, height) {
    var c = end.c;
    var l = end.l - 1;
    var y = 0;
    var bottom = null;
    var start = null;
    for (;;) {
      var chunk = chunks[c];
      if (!chunk) return undefined;
      for (; l >= 0; l--) {
        var line = chunk.lines[l];
        if (bottom === null) bottom = y + line.bottom;
        else if (bottom - (y + line.top) > height + 0.5) return start;
        start = { c: c, l: l };
      }
      c--;
      if (c < 0) return start;
      if (!chunks[c]) return undefined;
      y -= chunks[c].height;
      l = chunks[c].lines.length - 1;
    }
  }

  function extend(chunks, pages, height) {
    if (pages.length === 0) {
      var c = 0;
      while (c < chunks.length && chunks[c] && chunks[c].lines.length === 0) c++;
      if (c === chunks.length) return true;
      if (!chunks[c]) return false;
      pages.push({ c: c, l: 0 });
    }
    for (;;) {
      var page = fill(chunks, pages[pages.length - 1], height);
      if (!page) return false;
      if (!page.next) return true;
      pages.push(page.next);
    }
  }

  function pageOf(pages, place) {
    var low = 0;
    var high = pages.length;
    while (low < high) {
      var middle = (low + high) >> 1;
      if (isBefore(place, pages[middle])) high = middle;
      else low = middle + 1;
    }
    return Math.max(0, low - 1);
  }

  return { isBefore: isBefore, fill: fill, fillBack: fillBack, extend: extend, pageOf: pageOf };
}
`;
