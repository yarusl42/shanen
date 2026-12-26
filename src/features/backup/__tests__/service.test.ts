import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import Database from 'better-sqlite3';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

import journal from '@/db/migrations/meta/_journal.json';
import * as schema from '@/db/schema';
import { seedDefaultDictionary } from '@/db/seed';
import { setSetting } from '@/db/settings';

import type { ArchivedFile, Manifest } from '../manifest';
import type { NativeArchive } from '../native';
import { createBackupService, explain, type BackupFiles } from '../service';

const DOCUMENT = '11111111-1111-4111-8111-111111111111';
const VIDEO = '22222222-2222-4222-8222-222222222222';
const TIMES = journal.entries.map(({ when }) => when);
const run = (signal = new AbortController().signal) => [signal, () => {}] as const;

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'backup-'));
});
afterEach(() => rmSync(root, { recursive: true }));

const put = (path: string, content: string | Buffer) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
};
const open = (path: string) => {
  const sqlite = new Database(path);
  sqlite.pragma('foreign_keys = ON');
  return { sqlite, db: drizzle(sqlite) };
};
const bringUpToDate = (db: ReturnType<typeof open>['db']) => migrate(db, { migrationsFolder: 'src/db/migrations' });

/** Stands in for the native module: an archive is a folder. The real one is tested on a phone. */
function makeNative() {
  let cancelled = false;
  const native: NativeArchive = {
    async write(target, manifest, files) {
      const list: ArchivedFile[] = files.map(({ name, path }) => {
        const content = readFileSync(path);
        put(join(target, name), content);
        return { name, bytes: content.length, sha256: createHash('sha256').update(content).digest('hex') };
      });
      put(join(target, 'manifest.json'), JSON.stringify({ ...JSON.parse(manifest), files: list }));
      return !cancelled;
    },
    readManifest: async (source) => readFileSync(join(source, 'manifest.json'), 'utf8'),
    async extract(source, directory, files) {
      for (const { name, sha256 } of files) {
        const content = readFileSync(join(source, name));
        if (createHash('sha256').update(content).digest('hex') !== sha256) {
          throw Object.assign(new Error('checksum'), { code: 'ERR_DAMAGED' });
        }
        put(join(directory, name), content);
      }
      return !cancelled;
    },
    cancel: () => {
      cancelled = true;
    },
    rename: () => {},
    addListener: () => ({ remove() {} }),
  };
  return native;
}

function setup() {
  const app = join(root, 'app');
  mkdirSync(app);
  const { sqlite, db } = open(join(app, 'learning.db'));
  bringUpToDate(db);
  seedDefaultDictionary(db);
  let ready = false;
  const incoming = join(root, 'incoming');
  const files: BackupFiles = {
    find(name) {
      const path = join(app, name);
      return existsSync(path) ? { path, bytes: statSync(path).size } : null;
    },
    prepareSnapshot: () => join(root, 'snapshot.db'),
    removeSnapshot: () => rmSync(join(root, 'snapshot.db'), { force: true }),
    prepareIncoming() {
      mkdirSync(incoming);
      return incoming;
    },
    removeIncoming: () => rmSync(incoming, { recursive: true, force: true }),
    async openIncoming(work) {
      const opened = open(join(incoming, 'db/learning.db'));
      const fresh = open(':memory:');
      bringUpToDate(fresh.db);
      try {
        return await work(opened.db, async () => bringUpToDate(opened.db), fresh.db);
      } finally {
        opened.sqlite.close();
        fresh.sqlite.close();
      }
    },
    markReady: () => {
      ready = true;
    },
  };
  const service = createBackupService({
    db,
    native: makeNative(),
    files,
    appVersion: '1.0.0',
    knownMigrations: TIMES,
    now: () => 5000,
  });
  return { app, db, sqlite, service, incoming, isReady: () => ready };
}

/** Something in every table. */
function populate({ app, db }: ReturnType<typeof setup>) {
  const [{ id: dictionaryId }] = db.select().from(schema.dictionary).all();
  db.insert(schema.dictionary).values({ id: 'second', name: 'שני', createdAt: 2 }).run();
  const word = { hebrew: 'שלום', english: 'peace', hebrewNormalized: 'שלום', englishNormalized: 'peace', createdAt: 3, updatedAt: 4 };
  db.insert(schema.vocabulary)
    .values([
      { id: 'w1', dictionaryId, ...word, exampleHebrew: 'שלום לך.', exampleOrigin: 'generated', niqqud: 'שָׁלוֹם', phonetic: 'shalom' },
      { id: 'w2', dictionaryId: 'second', ...word },
    ])
    .run();
  db.insert(schema.acceptedSpelling).values({ vocabularyId: 'w1', targetKey: 'a', spellingKey: 'b', spelling: 'b', createdAt: 1 }).run();
  db.insert(schema.audioAsset).values({ key: 'k', text: 'שלום', voice: 'v', fileName: 'rec-1.mp3', createdAt: 1 }).run();
  db.insert(schema.audioRequest).values({ key: 'q', text: 'x', voice: 'v', status: 'pending', problem: 'offline', createdAt: 1 }).run();
  db.insert(schema.speechUsage).values({ month: '2026-12', requests: 2, characters: 9 }).run();
  setSetting(db, 'activeDictionaryId', 'second');
  db.insert(schema.reviewState)
    .values([
      { vocabularyId: 'w1', mode: 'flashcard-he-en', stage: 3, nextReviewAt: 123456789, lastReviewedAt: 5 },
      { vocabularyId: 'w1', mode: 'dictation', stage: 1, nextReviewAt: 987654321, lastReviewedAt: 6 },
    ])
    .run();
  db.insert(schema.trainingSession)
    .values({ id: 's', mode: 'dictation', status: 'active', startedAt: 1, activeMs: 2, lastActivityAt: 3, dictionaryIds: ['second'] })
    .run();
  db.insert(schema.sessionItem).values({ id: 'i', sessionId: 's', vocabularyId: 'w1', mode: 'dictation', position: 1.5, status: 'pending', attempts: 1 }).run();
  db.insert(schema.attempt).values({ id: 'a', sessionItemId: 'i', number: 1, outcome: 'incorrect', answer: 'שלם', createdAt: 9 }).run();
  db.insert(schema.reviewEvent)
    .values({ id: 'e', vocabularyId: 'w1', mode: 'dictation', sessionId: 's', kind: 'scheduled', result: 'skipped', oldStage: 1, newStage: 1, createdAt: 8 })
    .run();
  db.insert(schema.readerDocument).values({ id: DOCUMENT, dictionaryId, title: 'ספר', format: 'epub', fileName: 'ספר.epub', warnings: ['w'], createdAt: 1 }).run();
  const block = { documentId: DOCUMENT, section: 1, direction: 'rtl' as const, styles: [] };
  db.insert(schema.readerBlock)
    .values([
      { ...block, id: 's1b1', position: 1, kind: 'paragraph', text: 'שלום לך' },
      { ...block, id: 's1b2', position: 2, kind: 'image', text: '', asset: 'image1.png' },
    ])
    .run();
  db.insert(schema.readerPage).values({ documentId: DOCUMENT, page: 1, status: 'missing', revision: 0, draft: { text: 'd', confidence: 5 } }).run();
  db.insert(schema.readerState).values({ documentId: DOCUMENT, blockId: 's1b1', section: 1, token: 1, offset: 2.5, progress: 0.5, updatedAt: 1 }).run();
  db.insert(schema.readerAnnotation)
    .values({ documentId: DOCUMENT, blockId: 's1b1', token: 0, kind: 'niqqud', original: 'שלום', value: 'שָׁלוֹם', status: 'active', createdAt: 1 })
    .run();
  db.insert(schema.media)
    .values({ id: VIDEO, dictionaryId, title: 'סרט', kind: 'video', fileName: 'a.mp4', bytes: 5, durationMs: 9000, language: 'he', status: 'partial', transcribedMs: 3000, positionMs: 10, createdAt: 1 })
    .run();
  db.insert(schema.transcriptSegment).values({ mediaId: VIDEO, id: 't100', startMs: 100, endMs: 900, text: 'שלום', recognized: 'שלם' }).run();
  db.insert(schema.transcriptAnnotation).values({ mediaId: VIDEO, segmentId: 't100', token: 0, kind: 'niqqud', original: 'שלום', value: 'שָׁלוֹם', createdAt: 1 }).run();
  db.insert(schema.vocabularySource).values({ vocabularyId: 'w1', mediaId: VIDEO, startMs: 100, endMs: 900 }).run();
  put(join(app, `files/reader/${DOCUMENT}/original`), 'epub');
  put(join(app, `files/reader/${DOCUMENT}/image1.png`), 'png');
  put(join(app, 'files/speech/rec-1.mp3'), 'mp3');
  put(join(app, `files/media/${VIDEO}/original`), 'video');
}

const dump = (sqlite: Database.Database) => {
  const tables = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[];
  return Object.fromEntries(tables.map(({ name }) => [name, sqlite.prepare(`SELECT * FROM "${name}"`).all()]));
};

async function backUp(context: ReturnType<typeof setup>, includeMedia = true): Promise<{ archive: string; manifest: Manifest }> {
  const archive = join(root, 'archive');
  expect(await context.service.create(archive, { includeMedia }, ...run())).toBe(true);
  return { archive, manifest: await context.service.inspect(archive) };
}

it('gives back every value of every table, and every file', async () => {
  const context = setup();
  populate(context);
  const before = dump(context.sqlite);
  // The test is only worth something when no table was forgotten.
  for (const [name, rows] of Object.entries(before)) expect([name, rows.length > 0]).toEqual([name, true]);

  const { archive, manifest } = await backUp(context);
  expect(manifest.counts).toEqual({ dictionaries: 2, words: 2, sessions: 1, documents: 1, media: 1, recordings: 1 });
  expect(manifest.missing).toEqual([]);
  expect(existsSync(join(root, 'snapshot.db'))).toBe(false);

  expect(await context.service.prepareRestore(archive, manifest, ...run())).toBe(true);
  expect(context.isReady()).toBe(true);
  const restored = open(join(context.incoming, 'db/learning.db'));
  expect(dump(restored.sqlite)).toEqual(before);
  restored.sqlite.close();
  for (const name of [`reader/${DOCUMENT}/original`, `reader/${DOCUMENT}/image1.png`, 'speech/rec-1.mp3', `media/${VIDEO}/original`]) {
    expect(readFileSync(join(context.incoming, 'files', name))).toEqual(readFileSync(join(context.app, 'files', name)));
  }
});

it('tells the size beforehand', () => {
  const context = setup();
  populate(context);
  const { bytes, mediaBytes } = context.service.measure();
  expect(mediaBytes).toBe(5);
  expect(bytes).toBe(statSync(join(context.app, 'learning.db')).size + 'epub'.length + 'png'.length + 'mp3'.length);
});

it('can leave out the videos, and says so', async () => {
  const context = setup();
  populate(context);
  const { archive, manifest } = await backUp(context, false);
  expect(manifest.includesMedia).toBe(false);
  expect(manifest.files.map(({ name }) => name).filter((name) => name.includes('media'))).toEqual([]);
  expect(await context.service.prepareRestore(archive, manifest, ...run())).toBe(true);
});

it('names files that were already gone', async () => {
  const context = setup();
  populate(context);
  rmSync(join(context.app, 'files/speech/rec-1.mp3'));
  const { archive, manifest } = await backUp(context);
  expect(manifest.missing).toEqual(['files/speech/rec-1.mp3']);
  expect(await context.service.prepareRestore(archive, manifest, ...run())).toBe(true);
});

it('brings an older backup up to date', async () => {
  const context = setup();
  populate(context);
  const { archive, manifest } = await backUp(context);
  // As it was before stage 16.
  const path = join(archive, 'db/learning.db');
  const old = new Database(path);
  old.exec('DROP TABLE vocabulary_source; DROP TABLE transcript_annotation; DROP TABLE transcript_segment; DROP TABLE media;');
  old.prepare('DELETE FROM __drizzle_migrations WHERE created_at >= ?').run(TIMES[9]);
  old.close();
  const adapted = adapt(archive, manifest, { counts: { ...manifest.counts, media: 0 } });
  expect(await context.service.prepareRestore(archive, adapted, ...run())).toBe(true);
});

/** Corrects the checksum after a change, as someone who wants to do harm would. */
function adapt(archive: string, manifest: Manifest, change: Partial<Manifest> = {}): Manifest {
  const content = readFileSync(join(archive, 'db/learning.db'));
  const sha256 = createHash('sha256').update(content).digest('hex');
  return {
    ...manifest,
    files: manifest.files.map((file) => (file.name === 'db/learning.db' ? { ...file, sha256, bytes: content.length } : file)),
    ...change,
  };
}

const change = (statements: string) => (path: string) => {
  const sqlite = new Database(path);
  sqlite.pragma('foreign_keys = OFF');
  sqlite.exec(statements);
  sqlite.close();
};

it.each([
  ['a table is missing', change('DROP TABLE attempt'), 'damaged'],
  ['a column was added', change('ALTER TABLE media ADD extra text'), 'damaged'],
  ['there is a trigger', change('CREATE TRIGGER t AFTER INSERT ON setting BEGIN DELETE FROM vocabulary; END'), 'damaged'],
  ['there is a view', change('CREATE VIEW v AS SELECT 1'), 'damaged'],
  ['a word belongs to nothing', change("UPDATE vocabulary SET dictionary_id = 'nothing' WHERE id = 'w2'"), 'damaged'],
  ['words are missing', change("DELETE FROM vocabulary WHERE id = 'w2'"), 'damaged'],
  ['a file name leaves its folder', change("UPDATE audio_asset SET file_name = '../../SQLite/learning.db'"), 'damaged'],
  ['a folder name leaves its folder', change("UPDATE media SET id = '../reader'; UPDATE transcript_segment SET media_id = '../reader'; UPDATE transcript_annotation SET media_id = '../reader'; UPDATE vocabulary_source SET media_id = '../reader'"), 'damaged'],
  ['a file is not in it', change("UPDATE audio_asset SET file_name = 'other.mp3'"), 'missing'],
  ['it has a later migration', change("INSERT INTO __drizzle_migrations (hash, created_at) VALUES ('', 9999999999999)"), 'newer version'],
  ['it is not a database', (path: string) => writeFileSync(path, 'nothing like a database'.repeat(100)), 'damaged'],
  ['pages are overwritten', (path: string) => {
    const content = readFileSync(path);
    content.fill(7, 8192, 20000);
    writeFileSync(path, content);
  }, 'damaged'],
])('refuses a backup when %s', async (_, spoil, message) => {
  const context = setup();
  populate(context);
  const before = dump(context.sqlite);
  const { archive, manifest } = await backUp(context);
  spoil(join(archive, 'db/learning.db'));
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  await expect(context.service.prepareRestore(archive, adapt(archive, manifest), ...run())).rejects.toThrow(message);
  expect(context.isReady()).toBe(false);
  expect(existsSync(context.incoming)).toBe(false);
  expect(dump(context.sqlite)).toEqual(before);
});

it('refuses a file that differs from its checksum', async () => {
  const context = setup();
  populate(context);
  const { archive, manifest } = await backUp(context);
  writeFileSync(join(archive, 'files/speech/rec-1.mp3'), 'mp4');
  const error = await context.service.prepareRestore(archive, manifest, ...run()).catch((reason) => reason);
  expect(explain(error)).toBe('This backup is damaged.');
  expect(existsSync(context.incoming)).toBe(false);
});

it('leaves everything as it is when cancelled', async () => {
  const context = setup();
  populate(context);
  const { archive, manifest } = await backUp(context);
  const controller = new AbortController();
  const restoring = context.service.prepareRestore(archive, manifest, ...run(controller.signal));
  controller.abort();
  expect(await restoring).toBe(false);
  expect(context.isReady()).toBe(false);
  expect(existsSync(context.incoming)).toBe(false);
});

it('never includes models or keys', async () => {
  const context = setup();
  populate(context);
  put(join(context.app, 'files/examples/model.gguf'), 'model');
  put(join(context.app, 'files/speech/left-over.mp3'), 'x');
  const { manifest } = await backUp(context);
  expect(manifest.files.map(({ name }) => name).sort()).toEqual([
    'db/learning.db',
    `files/media/${VIDEO}/original`,
    `files/reader/${DOCUMENT}/image1.png`,
    `files/reader/${DOCUMENT}/original`,
    'files/speech/rec-1.mp3',
  ]);
  // The key is in the secure storage of the phone. Nothing like it may ever be a setting.
  const keys = context.db.all<{ key: string }>(sql`SELECT key FROM setting`).map(({ key }) => key);
  expect(keys.filter((key) => /key|token|secret|password/i.test(key))).toEqual([]);
});

it('relies on migrations that are in order', () => {
  expect([...TIMES].sort((a, b) => a - b)).toEqual(TIMES);
});
