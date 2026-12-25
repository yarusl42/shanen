import { unzipSync, type UnzipFileInfo } from 'fflate';
import { Parser } from 'htmlparser2';

import {
  cleanTitle,
  finishBlocks,
  pause,
  ReaderImportError,
  titleFromFileName,
  type Block,
  type Direction,
  type ImportedDocument,
} from './model';
import { parseXhtml } from './xhtml';

export const MAX_EPUB_BYTES = 50 * 1024 * 1024;
const MAX_FILES = 10_000;
/** Of everything inside, unpacked. */
const MAX_UNPACKED = 300 * 1024 * 1024;
const MAX_TEXT_FILE = 10 * 1024 * 1024;
const MAX_TEXT = 60 * 1024 * 1024;
const MAX_IMAGE = 2 * 1024 * 1024;
const MAX_IMAGES = 40 * 1024 * 1024;

const BROKEN = 'This EPUB file is damaged or incomplete.';
const PROTECTED = 'This book is protected by DRM, so it cannot be opened here.';
const UNSAFE = 'This EPUB file contains unsafe file paths.';

export type Limits = { files: number; unpacked: number; text: number };

/** Reads single files of the archive, so that only what is needed is unpacked. */
function openArchive(bytes: Uint8Array, limits: Limits) {
  const files = new Map<string, UnzipFileInfo>();
  let unpacked = 0;
  try {
    unzipSync(bytes, {
      filter(file) {
        files.set(file.name, file);
        unpacked += file.originalSize;
        return false;
      },
    });
  } catch {
    throw new ReaderImportError(BROKEN);
  }
  if (files.size === 0) throw new ReaderImportError(BROKEN);
  for (const name of files.keys()) {
    if (/^[/\\]|^[A-Za-z]:|\\|\0/.test(name) || name.split('/').includes('..')) {
      throw new ReaderImportError(UNSAFE);
    }
  }
  if (files.size > limits.files || unpacked > limits.unpacked) {
    throw new ReaderImportError('This book is too large when unpacked.');
  }

  /** Null when there is no such file. The size is what the archive declares, and never exceeded. */
  function read(name: string, limit: number): Uint8Array | null {
    const info = files.get(name);
    if (!info) return null;
    if (info.originalSize > limit) throw new ReaderImportError('This book is too large when unpacked.');
    try {
      const data = unzipSync(bytes, { filter: (file) => file.name === name })[name];
      if (data?.length !== info.originalSize) throw new Error('Unexpected size');
      return data;
    } catch {
      throw new ReaderImportError(BROKEN);
    }
  }

  function readText(name: string): string | null {
    const data = read(name, MAX_TEXT_FILE);
    if (data === null) return null;
    const utf16 = data[0] === 0xff && data[1] === 0xfe ? 'utf-16le' : data[0] === 0xfe && data[1] === 0xff ? 'utf-16be' : null;
    try {
      return new TextDecoder(utf16 ?? 'utf-8', { fatal: true }).decode(data).replace(/^\uFEFF/, '');
    } catch {
      throw new ReaderImportError('The text of this book has an unsupported encoding.');
    }
  }

  return { files, read, readText };
}

type Element = { name: string; attributes: Record<string, string>; text: string };

/** All elements in document order, without namespace prefixes. */
function readXml(xml: string): Element[] {
  const elements: Element[] = [];
  const open: Element[] = [];
  const local = (name: string) => name.replace(/^.*:/, '');
  const parser = new Parser(
    {
      onopentag(name, attributes) {
        const element = { name: local(name), attributes, text: '' };
        elements.push(element);
        open.push(element);
      },
      ontext(text) {
        const element = open.at(-1);
        if (element) element.text += text;
      },
      onclosetag: () => void open.pop(),
    },
    { xmlMode: true }
  );
  parser.end(xml);
  return elements;
}

/** The path inside the archive a link leads to. Null for anything outside the book. */
export function resolvePath(from: string, href: string): string | null {
  const [path] = href.split(/[?#]/);
  if (!path || /^[A-Za-z][A-Za-z0-9+.-]*:|^\/\/|\\/.test(path)) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return null;
  }
  const parts = decoded.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const part of decoded.split('/')) {
    if (part === '..') {
      if (parts.length === 0) return null;
      parts.pop();
    } else if (part !== '.' && part !== '') parts.push(part);
  }
  return parts.join('/');
}

/** Scrambled fonts are common in free books and do not matter here. Anything else is DRM. */
function checkProtection(archive: ReturnType<typeof openArchive>) {
  if (archive.files.has('META-INF/rights.xml') || archive.files.has('META-INF/sinf.xml')) {
    throw new ReaderImportError(PROTECTED);
  }
  const encryption = archive.readText('META-INF/encryption.xml');
  if (encryption === null) return;
  let algorithm = '';
  for (const { name, attributes } of readXml(encryption)) {
    if (name === 'EncryptedData') algorithm = '';
    if (name === 'EncryptionMethod') algorithm = attributes.Algorithm ?? '';
    if (
      name === 'CipherReference' &&
      !/^http:\/\/(www\.idpf\.org\/2008\/embedding|ns\.adobe\.com\/pdf\/enc#RC)$/.test(algorithm)
    ) {
      throw new ReaderImportError(PROTECTED);
    }
  }
}

function imageExtension(data: Uint8Array): string | null {
  const starts = (...bytes: number[]) => bytes.every((byte, index) => data[index] === byte);
  if (starts(0xff, 0xd8, 0xff)) return 'jpg';
  if (starts(0x89, 0x50, 0x4e, 0x47)) return 'png';
  if (starts(0x47, 0x49, 0x46, 0x38)) return 'gif';
  if (starts(0x52, 0x49, 0x46, 0x46) && data[8] === 0x57 && data[9] === 0x45) return 'webp';
  return null;
}

export async function importEpub(
  bytes: Uint8Array,
  fileName: string,
  {
    signal,
    onProgress,
    limits = { files: MAX_FILES, unpacked: MAX_UNPACKED, text: MAX_TEXT },
  }: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void; limits?: Limits } = {}
): Promise<ImportedDocument> {
  if (bytes.length > MAX_EPUB_BYTES) {
    throw new ReaderImportError(`This file is larger than ${MAX_EPUB_BYTES / 1024 / 1024} MB.`);
  }
  const archive = openArchive(bytes, limits);
  const warnings: string[] = [];

  const type = archive.readText('mimetype')?.trim();
  if (type !== undefined && type !== 'application/epub+zip') {
    throw new ReaderImportError('This file is not an EPUB book.');
  }
  const container = archive.readText('META-INF/container.xml');
  if (container === null) throw new ReaderImportError('This file is not an EPUB book.');
  checkProtection(archive);

  const root = readXml(container).find(({ name }) => name === 'rootfile')?.attributes['full-path'];
  const packagePath = root === undefined ? null : resolvePath('', root);
  const opf = packagePath === null ? null : archive.readText(packagePath);
  if (packagePath === null || opf === null) throw new ReaderImportError(BROKEN);

  const elements = readXml(opf);
  const manifest = new Map<string, { path: string | null; type: string; properties: string }>();
  for (const { name, attributes } of elements) {
    if (name !== 'item' || !attributes.id) continue;
    manifest.set(attributes.id, {
      path: resolvePath(packagePath, attributes.href ?? ''),
      type: attributes['media-type'] ?? '',
      properties: attributes.properties ?? '',
    });
  }
  const spine = elements.filter(({ name }) => name === 'itemref');
  if (spine.length === 0) throw new ReaderImportError(BROKEN);
  const language = elements.find(({ name }) => name === 'language')?.text.trim().toLowerCase() ?? '';
  const fallback: Direction = /^(he|iw)\b/.test(language) ? 'rtl' : 'ltr';

  const assets = new Map<string, Uint8Array>();
  /** By path in the archive. Null for a picture that cannot be shown. */
  const images = new Map<string, string | null>();
  let imageBytes = 0;
  const addImage = (path: string | null): string | null => {
    if (path === null) return null;
    const known = images.get(path);
    if (known !== undefined) return known;
    let asset: string | null = null;
    const size = archive.files.get(path)?.originalSize ?? Infinity;
    if (size <= MAX_IMAGE && imageBytes + size <= MAX_IMAGES) {
      const data = archive.read(path, MAX_IMAGE);
      const extension = data && imageExtension(data);
      if (data && extension) {
        asset = `image${assets.size + 1}.${extension}`;
        assets.set(asset, data);
        imageBytes += size;
      }
    }
    images.set(path, asset);
    return asset;
  };

  const blocks: Block[] = [];
  const omitted = new Set<string>();
  let missing = 0;
  let textBytes = 0;
  for (const [index, { attributes }] of spine.entries()) {
    onProgress?.(index, spine.length);
    await pause(signal);
    const item = manifest.get(attributes.idref ?? '');
    // The table of contents is a list of links, which would lead nowhere here.
    if (item?.properties.split(/\s+/).includes('nav')) continue;
    const path = item?.path ?? null;
    if (!item || path === null || !archive.files.has(path) || !/html/.test(item.type)) {
      missing++;
      continue;
    }
    textBytes += archive.files.get(path)?.originalSize ?? 0;
    if (textBytes > limits.text) throw new ReaderImportError('This book is too large when unpacked.');
    const html = archive.readText(path) ?? '';
    const chapter = parseXhtml(html, (href) => addImage(resolvePath(path, href)));
    chapter.omitted.forEach((kind) => omitted.add(kind));
    // Numbered by the place in the spine, so skipping a chapter does not shift the others.
    blocks.push(
      ...finishBlocks(index + 1, chapter.blocks.map((block) => ({ ...block, source: path })), { fallback })
    );
  }
  onProgress?.(spine.length, spine.length);

  if (!blocks.some(({ kind, text }) => kind !== 'notice' && kind !== 'image' && text)) {
    throw new ReaderImportError('No text was found in this book.');
  }
  if (missing > 0) {
    warnings.push(`${missing} ${missing === 1 ? 'chapter is' : 'chapters are'} missing or unreadable.`);
  }
  if (omitted.size > 0) warnings.push(`Left out: ${[...omitted].sort().join(', ')}.`);

  const title = cleanTitle(elements.find(({ name }) => name === 'title')?.text ?? '');
  return {
    format: 'epub',
    title: title || titleFromFileName(fileName),
    blocks,
    warnings,
    assets,
    pages: [],
  };
}
