import { backupFileName, BackupError, isAllowedName, parseManifest, totalBytes } from '../manifest';

const ID = '7b0f6c1e-3f0a-4d53-9a51-0c6f4f1f9d10';
const file = (name: string, bytes = 5) => ({ name, bytes, sha256: 'a'.repeat(64) });
const good = {
  format: 'learning-app-backup',
  version: 1,
  appVersion: '1.0.0',
  createdAt: 1000,
  counts: { dictionaries: 1, words: 2, sessions: 3, documents: 4, media: 5, recordings: 6 },
  includesMedia: true,
  missing: [`files/media/${ID}/original`],
  files: [file('db/learning.db'), file(`files/reader/${ID}/image1.png`, 7), file('files/speech/abc-1.mp3')],
};
const parse = (change: object) => parseManifest(JSON.stringify({ ...good, ...change }));

it('accepts a complete list', () => {
  expect(parse({})).toEqual(good);
  expect(totalBytes(parse({}))).toBe(17);
});

it.each([
  '../db/learning.db',
  'db/../learning.db',
  '/etc/passwd',
  `files/reader/${ID}/../../x`,
  `files/reader/${ID}/..`,
  `files/reader/${ID}/a/b`,
  'files/reader/other/original',
  'files/speech/..',
  'files/speech/.hidden',
  'files/speech/a\\b.mp3',
  'files/speech/a.mp3\n',
  'files/examples/model.gguf',
  'db/learning.db-wal',
  'manifest.json',
  '',
])('refuses the name %j', (name) => {
  expect(isAllowedName(name)).toBe(false);
  expect(() => parse({ files: [...good.files, file(name)] })).toThrow(BackupError);
  expect(() => parse({ missing: [name] })).toThrow(BackupError);
});

it.each([
  ['a file twice', { files: [...good.files, good.files[0]] }],
  ['no database', { files: good.files.slice(1) }],
  ['a wrong size', { files: [file('db/learning.db', -1)] }],
  ['a missing checksum', { files: [{ name: 'db/learning.db', bytes: 1 }] }],
  ['missing counts', { counts: { words: 1 } }],
  ['no date', { createdAt: 'today' }],
  ['no list', { files: null }],
  ['version 0', { version: 0 }],
])('refuses %s', (_, change) => {
  expect(() => parse(change)).toThrow('damaged');
});

it('explains other files and newer versions', () => {
  expect(() => parse({ version: 2 })).toThrow('newer version');
  expect(() => parse({ format: 'learning-app-dictionary' })).toThrow('not a backup');
  expect(() => parseManifest('null')).toThrow('not a backup');
  expect(() => parseManifest('{')).toThrow('damaged');
});

it('names the file after the local time', () => {
  expect(backupFileName(new Date(2026, 0, 5, 7, 9))).toBe('learning-app-backup-2026-01-05-0709.zip');
});
