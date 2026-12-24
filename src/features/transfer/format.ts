import type { VocabularyEntry } from '@/db/schema';
import { findBlankSides, type ImportDraft } from '@/features/vocabulary/repository';
import { currentValue, formsOf, type FormName, type WordForm } from '@/features/vocabulary/word-forms';

/** The file format is documented in docs/dictionary-format.md. */
export const FORMAT = 'hebrew-english-dictionary';
export const SCHEMA_VERSION = 1;

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_ENTRIES = 20_000;
export const MAX_TEXT_LENGTH = 10_000;

const FIELDS = ['hebrew', 'english', 'exampleHebrew', 'exampleEnglish'] as const;

/** Only the user's own forms are transferred. Generated ones can be generated again. */
const FORMS = ['niqqud', 'phonetic'] as const satisfies FormName[];

type ExportedEntry = Pick<VocabularyEntry, (typeof FIELDS)[number]> & Parameters<typeof formsOf>[0];

function manualValue(form: WordForm | null, hebrew: string): string | undefined {
  return form?.origin === 'manual' ? (currentValue(form, hebrew) ?? undefined) : undefined;
}

export function serializeDictionary(
  dictionaryName: string,
  entries: ExportedEntry[],
  exportedAt: Date
): string {
  return JSON.stringify(
    {
      format: FORMAT,
      schemaVersion: SCHEMA_VERSION,
      exportedAt: exportedAt.toISOString(),
      dictionaryName,
      entries: entries.map((entry) => {
        const forms = formsOf(entry);
        return {
          hebrew: entry.hebrew,
          english: entry.english,
          // JSON.stringify leaves out undefined values.
          exampleHebrew: entry.exampleHebrew ?? undefined,
          exampleEnglish: entry.exampleEnglish ?? undefined,
          niqqud: manualValue(forms.niqqud, entry.hebrew),
          phonetic: manualValue(forms.phonetic, entry.hebrew),
        };
      }),
    },
    null,
    2
  );
}

export type ParsedEntry = {
  /** Position in the file, starting at 1. */
  position: number;
  draft: ImportDraft;
};

export type InvalidEntry = { position: number; reason: string };

export type ParsedFile = {
  dictionaryName: string | null;
  valid: ParsedEntry[];
  invalid: InvalidEntry[];
};

/** A problem with the file as a whole. The message is shown to the user. */
export class TransferError extends Error {}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Reads the known fields and ignores all others. Returns a reason when the entry is unusable. */
function parseEntry(entry: unknown): ImportDraft | string {
  if (!isObject(entry)) return 'Not an entry.';
  const draft = {
    hebrew: '',
    english: '',
    exampleHebrew: '',
    exampleEnglish: '',
    niqqud: '',
    phonetic: '',
  };
  for (const field of [...FIELDS, ...FORMS]) {
    const value = entry[field] ?? '';
    if (typeof value !== 'string') return `“${field}” is not text.`;
    if (value.length > MAX_TEXT_LENGTH) return `“${field}” is too long.`;
    // SQLite text functions stop at a NUL character.
    if (value.includes('\0')) return `“${field}” contains an invalid character.`;
    draft[field] = value;
  }
  const blank = findBlankSides(draft);
  if (blank.length === 2) return 'Hebrew and English are missing.';
  if (blank.length === 1) return `${blank[0] === 'hebrew' ? 'Hebrew' : 'English'} is missing.`;
  const { niqqud, phonetic, ...texts } = draft;
  if (!niqqud && !phonetic) return texts;
  const form = (value: string): WordForm | null =>
    value ? { value, origin: 'manual', source: texts.hebrew, version: null } : null;
  return { ...texts, forms: { niqqud: form(niqqud), phonetic: form(phonetic) } };
}

/** Throws a TransferError when nothing in the file can be used. */
export function parseDictionaryFile(text: string): ParsedFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new TransferError('This file is not valid JSON.');
  }
  if (!isObject(data) || data.format !== FORMAT) {
    throw new TransferError('This file is not a dictionary exported from this app.');
  }
  if (data.schemaVersion !== SCHEMA_VERSION) {
    throw new TransferError(
      typeof data.schemaVersion === 'number' && data.schemaVersion > SCHEMA_VERSION
        ? 'This file was made by a newer version of the app. Update the app to import it.'
        : 'This file has an unsupported format version.'
    );
  }
  if (!Array.isArray(data.entries)) {
    throw new TransferError('This file has no list of entries.');
  }
  if (data.entries.length > MAX_ENTRIES) {
    throw new TransferError(
      `This file has ${data.entries.length} entries. The limit is ${MAX_ENTRIES}.`
    );
  }

  const valid: ParsedEntry[] = [];
  const invalid: InvalidEntry[] = [];
  data.entries.forEach((entry: unknown, index) => {
    const position = index + 1;
    const result = parseEntry(entry);
    if (typeof result === 'string') invalid.push({ position, reason: result });
    else valid.push({ position, draft: result });
  });
  return {
    dictionaryName: typeof data.dictionaryName === 'string' ? data.dictionaryName : null,
    valid,
    invalid,
  };
}

export function checkFileSize(size: number) {
  if (size > MAX_FILE_BYTES) {
    throw new TransferError(`This file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
  }
}

export function decodeFile(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new TransferError('This file is not UTF-8 text.');
  }
}

/** For example "My dictionary 2026-12-24.json". Hebrew names are kept. */
export function exportFileName(dictionaryName: string, date: Date): string {
  const safeName = dictionaryName
    .replace(/[\\/:*?"<>|%#\u0000-\u001F]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+/, '') // A leading dot would hide the file.
    .slice(0, 60)
    .trim();
  const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-');
  return `${safeName || 'Dictionary'} ${day}.json`;
}
