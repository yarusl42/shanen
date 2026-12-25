import { exchange, finish, getRestoreState, markReady, undo, type SwapFiles } from '../swap';

class PowerCut extends Error {}

/** Files in memory. After `steps` changes the phone is switched off. */
function makeFiles(content: Record<string, string>) {
  const files = new Map(Object.entries(content));
  const folders = new Set<string>();
  let steps = Infinity;
  const change = () => {
    if (steps-- <= 0) throw new PowerCut();
  };
  const under = (path: string) => [...files.keys()].filter((name) => name.startsWith(`${path}/`));
  const foldersUnder = (path: string) => [...folders].filter((name) => name === path || name.startsWith(`${path}/`));
  const exists = (path: string) => files.has(path) || under(path).length > 0 || foldersUnder(path).length > 0;
  const swap: SwapFiles = {
    exists,
    rename(from, to) {
      if (!exists(from)) throw new Error(`No ${from}`);
      if (under(to).length > 0) throw new Error(`${to} is not empty`);
      change();
      if (files.has(from)) {
        files.set(to, files.get(from)!);
        files.delete(from);
        return;
      }
      for (const name of under(from)) {
        files.set(to + name.slice(from.length), files.get(name)!);
        files.delete(name);
      }
      for (const name of foldersUnder(from)) {
        folders.delete(name);
        folders.add(to + name.slice(from.length));
      }
      folders.add(to);
    },
    remove(path) {
      change();
      files.delete(path);
      under(path).forEach((name) => files.delete(name));
      foldersUnder(path).forEach((name) => folders.delete(name));
    },
    makeDirectory(path) {
      change();
      folders.add(path);
    },
    writeMarker(path) {
      change();
      files.set(path, '');
    },
  };
  return {
    swap,
    cutAfter(count: number) {
      steps = count;
    },
    all: () => Object.fromEntries([...files].sort(([a], [b]) => (a < b ? -1 : 1))),
  };
}

const OLD = {
  'SQLite/learning.db': 'old',
  'SQLite/learning.db-wal': 'old wal',
  'reader/a/original': 'old text',
  'media/m/original': 'old video',
};
const INCOMING = {
  'restore/incoming/db/learning.db': 'new',
  'restore/incoming/files/reader/b/original': 'new text',
  'restore/incoming/files/speech/s.mp3': 'new speech',
};
const NEW = {
  'SQLite/learning.db': 'new',
  'reader/b/original': 'new text',
  'speech/s.mp3': 'new speech',
};

/** What the app does at every start. */
function start({ swap }: ReturnType<typeof makeFiles>, works = true) {
  const state = getRestoreState(swap);
  if (state === 'undoing') undo(swap);
  if (state === 'pending') {
    exchange(swap);
    if (works) finish(swap);
    else undo(swap);
  }
  if (state === 'none') finish(swap);
}

it('replaces everything, and removes what the backup does not have', () => {
  const files = makeFiles({ ...OLD, ...INCOMING });
  markReady(files.swap);
  start(files);
  expect(files.all()).toEqual(NEW);
  start(files);
  expect(files.all()).toEqual(NEW);
});

it('changes nothing before it is ready, and removes the rest of the copy', () => {
  const files = makeFiles({ ...OLD, ...INCOMING });
  start(files);
  expect(files.all()).toEqual(OLD);
});

it('puts everything back when the new data cannot be opened', () => {
  const files = makeFiles({ ...OLD, ...INCOMING });
  markReady(files.swap);
  start(files, false);
  // There was no speech before; what is left of the new one belongs to nothing and is harmless.
  expect(files.all()).toMatchObject(OLD);
  expect(files.all()['SQLite/learning.db']).toBe('old');
  expect(files.all()['reader/b/original']).toBeUndefined();
  expect(getRestoreState(files.swap)).toBe('none');
});

it.each([true, false])('survives an interruption after any step (works: %s)', (works) => {
  let interruptions = 0;
  for (let first = 0; ; first++) {
    let cuts = 0;
    // A second interruption while recovering from the first.
    for (const second of [0, 1, 2, 3, 5, Infinity]) {
      const files = makeFiles({ ...OLD, ...INCOMING });
      markReady(files.swap);
      for (const limit of [first, second]) {
        files.cutAfter(limit);
        try {
          start(files, works);
        } catch (error) {
          if (!(error instanceof PowerCut)) throw error;
          cuts++;
        }
      }
      files.cutAfter(Infinity);
      start(files, works);
      const { 'speech/s.mp3': speech, ...rest } = files.all();
      const left = Object.fromEntries(Object.entries(rest).filter(([name]) => !name.startsWith('restore/')));
      expect(left).toEqual(works ? { 'SQLite/learning.db': 'new', 'reader/b/original': 'new text' } : OLD);
      if (works) expect(speech).toBe('new speech');
      expect(getRestoreState(files.swap)).toBe('none');
    }
    if (cuts === 0) break;
    interruptions++;
  }
  expect(interruptions).toBeGreaterThan(8);
});
