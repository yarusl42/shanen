import {
  finishBlocks,
  ReaderImportError,
  throwIfCancelled,
  titleFromFileName,
  type Block,
  type ImportedDocument,
  type RawBlock,
} from '../model';

import { layoutPage, type PageLayout } from './layout';
import type { NativePdf, PageContent } from './native';

export const MAX_PDF_BYTES = 300 * 1024 * 1024;
export const MAX_PAGES = 2000;

/** The first and last page to import, starting at 1. */
export type PageRange = { from: number; to: number };

/** Block ids of a page. The revision keeps ids apart when the page is recognized again. */
export const pagePrefix = (page: number, revision = 0) =>
  revision === 0 ? `p${page}` : `p${page}r${revision}`;

/** Shown in the text in place of a page without text, so that nothing is lost unnoticed. */
export const missingPageNotice = (page: number): RawBlock => ({
  kind: 'notice',
  text: `[Page ${page} has no readable text. It may be a scan or a picture.]`,
  direction: 'ltr',
  source: `page ${page}`,
});

export async function openPdf(native: NativePdf | null, path: string, size: number): Promise<number> {
  if (!native) {
    throw new ReaderImportError(
      'PDF files cannot be read in this build of the app. If you opened it in Expo Go, open the installed app instead.'
    );
  }
  if (size > MAX_PDF_BYTES) {
    throw new ReaderImportError(`This file is larger than ${MAX_PDF_BYTES / 1024 / 1024} MB.`);
  }
  let pages: number;
  try {
    pages = await native.getPageCount(path);
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : '';
    throw new ReaderImportError(
      code === 'ERR_PASSWORD'
        ? 'This PDF is protected by a password, so it cannot be opened here.'
        : 'This PDF file is damaged or not supported.'
    );
  }
  if (pages < 1) throw new ReaderImportError('This PDF has no pages.');
  return pages;
}

/** "3", "3 and 5", "3, 5 and 8–10". */
export function listPages(pages: number[]): string {
  const ranges: string[] = [];
  for (let index = 0; index < pages.length; ) {
    let end = index;
    while (pages[end + 1] === pages[end] + 1) end++;
    ranges.push(end > index ? `${pages[index]}–${pages[end]}` : `${pages[index]}`);
    index = end + 1;
  }
  return ranges.length > 1 ? `${ranges.slice(0, -1).join(', ')} and ${ranges.at(-1)}` : (ranges[0] ?? '');
}

const plural = (pages: number[]) => (pages.length === 1 ? 'Page' : 'Pages');

/** The same words in the same place on several pages are a header or footer, not part of the text. */
function findRepeated(layouts: Map<number, PageLayout>): Map<number, Set<number>> {
  const pagesByKey = new Map<string, { page: number; index: number }[]>();
  for (const [page, { blocks, margins }] of layouts) {
    for (const { index, place } of margins) {
      const text = blocks[index].text;
      const plain = text.replace(/[0-9\s]+/g, '');
      // A number alone counts as a page number; it differs on every page.
      const key = `${place}:${/^[\s\-–—.|]*$/.test(plain) ? '#' : plain}`;
      const list = pagesByKey.get(key) ?? [];
      if (!list.some((other) => other.page === page)) list.push({ page, index });
      pagesByKey.set(key, list);
    }
  }
  const repeated = new Map<number, Set<number>>();
  for (const [key, places] of pagesByKey) {
    // Page numbers are recognizable on fewer pages than running titles.
    if (places.length < (key.endsWith(':#') ? 2 : 3)) continue;
    for (const { page, index } of places) {
      repeated.set(page, (repeated.get(page) ?? new Set()).add(index));
    }
  }
  return repeated;
}

/** Reads one page at a time, so memory does not grow with the size of the file. */
export async function importPdf(
  native: NativePdf,
  path: string,
  fileName: string,
  total: number,
  range: PageRange,
  { signal, onProgress }: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void } = {}
): Promise<ImportedDocument> {
  const count = range.to - range.from + 1;
  if (count > MAX_PAGES) {
    throw new ReaderImportError(`Choose at most ${MAX_PAGES} pages at a time.`);
  }
  const layouts = new Map<number, PageLayout>();
  const failed: number[] = [];
  try {
    for (let page = range.from; page <= range.to; page++) {
      throwIfCancelled(signal);
      onProgress?.(page - range.from, count);
      let content: PageContent;
      try {
        content = JSON.parse(await native.readPage(path, page - 1));
      } catch (error) {
        console.warn(`Could not read page ${page}`, error);
        failed.push(page);
        layouts.set(page, { blocks: [], status: 'missing', complex: false, hasPicture: false, sideways: false, margins: [] });
        continue;
      }
      layouts.set(page, layoutPage(content));
    }
    throwIfCancelled(signal);
  } finally {
    await native.closeDocument().catch(() => {});
  }
  onProgress?.(count, count);

  const repeated = findRepeated(layouts);
  const blocks: Block[] = [];
  let removed = 0;
  for (const [page, layout] of layouts) {
    const skip = repeated.get(page);
    removed += skip?.size ?? 0;
    const raw =
      layout.status === 'missing'
        ? [missingPageNotice(page)]
        : layout.blocks
            .filter((_, index) => !skip?.has(index))
            .map((block) => ({ ...block, source: `page ${page}` }));
    blocks.push(...finishBlocks(page, raw, { prefix: pagePrefix(page) }));
  }

  const pagesWhere = (test: (layout: PageLayout) => boolean) =>
    [...layouts].filter(([, layout]) => test(layout)).map(([page]) => page);
  const warnings: string[] = [];
  const missing = pagesWhere(({ status }) => status === 'missing');
  const complex = pagesWhere((layout) => layout.complex);
  const pictures = pagesWhere(({ hasPicture }) => hasPicture);
  const sideways = pagesWhere((layout) => layout.sideways);
  if (count < total) warnings.push(`Only pages ${range.from}–${range.to} of ${total} were imported.`);
  if (missing.length > 0) {
    warnings.push(`${plural(missing)} ${listPages(missing)}: no readable text, probably scanned.`);
  }
  if (failed.length > 0) warnings.push(`${plural(failed)} ${listPages(failed)}: could not be read.`);
  if (complex.length > 0) {
    warnings.push(`${plural(complex)} ${listPages(complex)}: columns or a table. Check the order of the text.`);
  }
  if (pictures.length > 0) {
    warnings.push(`${plural(pictures)} ${listPages(pictures)}: pictures were left out, with any text in them.`);
  }
  if (sideways.length > 0) warnings.push(`${plural(sideways)} ${listPages(sideways)}: sideways text was left out.`);
  if (removed > 0) warnings.push(`${removed} repeated headers, footers or page numbers were left out.`);

  return {
    format: 'pdf',
    title: titleFromFileName(fileName),
    blocks,
    warnings,
    assets: new Map(),
    pages: [...layouts].map(([page, { status }]) => ({ page, status })),
  };
}
