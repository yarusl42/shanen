/** The screen that a file belongs to. */
export type Target = '/reader-import' | '/import' | '/backup';

/** How much of a file is looked at. */
export const HEAD = 2048;

/**
 * Tells what a file is from how it begins, since other apps report types and names unreliably. The
 * screen then checks the whole file.
 */
export function detectTarget(head: Uint8Array, name: string): Target {
  const start = Array.from(head.subarray(0, HEAD), (byte) => String.fromCharCode(byte)).join('');
  if (start.startsWith('PK')) {
    // The first entry of an EPUB is its type.
    const isBook = start.includes('mimetypeapplication/epub+zip') || /\.epub$/i.test(name);
    return isBook ? '/reader-import' : '/backup';
  }
  const text = start.replace(/^\xEF\xBB\xBF/, '').trimStart();
  return text.startsWith('{') && (/"format"\s*:/.test(text) || /\.json$/i.test(name))
    ? '/import'
    : '/reader-import';
}

/**
 * Whether an address is a file of another app. A link could name anything, so files of this app,
 * such as its database, are refused.
 */
export const isForeignFile = (uri: string | undefined): uri is string =>
  uri !== undefined && /^content:\/\/(?!com\.anonymous\.learningapp[./:])[^/@]+\/./i.test(uri);

/**
 * Writes the address of a file for a route. The router decodes a parameter once more for each
 * screen, which would change `%3A` to `:`, and Android gives access only to the exact address.
 */
export function toFileParam(uri: string): string {
  return encodeURIComponent(uri).replace(/~/g, '%7E').replace(/%/g, '~');
}

/** The address of a file from another app, or nothing when the parameter holds something else. */
export function fromFileParam(param: string | undefined): string | undefined {
  if (!param) return undefined;
  try {
    const uri = decodeURIComponent(param.replace(/~/g, '%'));
    return isForeignFile(uri) ? uri : undefined;
  } catch {
    return undefined;
  }
}
