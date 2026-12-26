import { marked } from 'marked';

import {
  cleanTitle,
  finishBlocks,
  pause,
  ReaderImportError,
  titleFromFileName,
  type ImportedDocument,
} from './model';
import { countLetters } from './tokens';
import { decodeText } from './txt';
import { parseXhtml } from './xhtml';

export const isMarkdownName = (name: string) => /\.(?:md|markdown|mdown|mkd)$/i.test(name);

/** Settings some editors keep at the top of a file. They are not a part of the text. */
const FRONT_MATTER = /^---\n(?:[^\n]*\n){0,200}?(?:---|\.\.\.)\n/;

/** HTML inside Markdown takes the same way as the chapters of a book: only its text is kept. */
export async function importMarkdown(
  bytes: Uint8Array,
  fileName: string,
  signal?: AbortSignal
): Promise<ImportedDocument> {
  const text = decodeText(bytes).replace(FRONT_MATTER, '');
  await pause(signal);
  const { blocks, omitted } = parseXhtml(marked.parse(text, { async: false, gfm: true }), () => null);
  if (!blocks.some(({ kind }) => kind !== 'notice')) throw new ReaderImportError('This file has no text.');
  await pause(signal);

  const { hebrew, latin } = countLetters(text);
  const heading = blocks.find(({ kind }) => kind === 'heading')?.text;
  return {
    format: 'md',
    title: cleanTitle(heading ?? '') || titleFromFileName(fileName) || 'Untitled',
    blocks: finishBlocks(1, blocks, { fallback: hebrew > latin ? 'rtl' : 'ltr' }),
    warnings: omitted.size > 0 ? [`Left out: ${[...omitted].join(', ')}.`] : [],
    assets: new Map(),
    pages: [],
  };
}
