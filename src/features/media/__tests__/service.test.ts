import type { Media } from '@/db/schema';
import { isTranscribing } from '@/lib/heavy-work';

import type { Recognized, Span } from '../plan';
import { createTranscriptionService, type LoadedSpeechModel } from '../service';

const VIDEO = { id: 'm', language: 'he', status: 'none', transcribedMs: 0 } as Media;

/** The samples only tell where they are from. */
const encode = (start: number, end: number) => new Float64Array([start, end]).buffer as ArrayBuffer;
const decodeSpan = (samples: ArrayBuffer) => new Float64Array(samples);

function setup({ media = VIDEO, length = 50_000, speech = [{ start: 1000, end: 20_000 }, { start: 22_000, end: 45_000 }] as Span[], languages = ['he'] } = {}) {
  const row = { ...media };
  const saved: Recognized[] = [];
  const calls: string[] = [];
  let loaded = 0;
  let most = 0;
  const load = (name: string) => {
    calls.push(`load ${name}`);
    most = Math.max(most, ++loaded);
    return async () => {
      loaded--;
    };
  };
  const context = {
    hear: ({ start, end }: Span): Recognized[] => [{ start: 0, end: end - start, text: `from ${start}` }],
    whileListening: () => {},
    paths: { language: 'base', speech: 'ivrit' } as { language: string; speech: string } | null,
    exists: true,
  };
  const native = {
    probe: jest.fn(),
    decode: jest.fn(async (): Promise<number | null> => length),
    cancelDecoding: jest.fn(),
    addListener: () => ({ remove() {} }),
  };
  const sound = { path: () => 'pcm', read: encode, remove: jest.fn() };
  const repository = {
    get: () => row,
    append: jest.fn((_: string, segments: Recognized[], ms: number) => {
      saved.push(...segments);
      Object.assign(row, { status: 'partial', transcribedMs: ms });
      return true;
    }),
    finish: jest.fn((_: string, ms: number) => {
      Object.assign(row, { status: 'done', transcribedMs: ms });
    }),
  };
  let asked = 0;
  const service = createTranscriptionService({
    native,
    repository,
    sound,
    model: { getPaths: async () => context.paths },
    getPath: () => 'file',
    exists: () => context.exists,
    beforeLoading: async () => {
      calls.push('free memory');
    },
    engine: {
      async loadDetector() {
        const release = load('detector');
        return {
          release,
          async detect(samples) {
            const [from, to] = decodeSpan(samples);
            return speech
              .filter(({ start, end }) => start < to && end > from)
              .map(({ start, end }) => ({ start: Math.max(start, from) - from, end: Math.min(end, to) - from }));
          },
        };
      },
      async loadModel(path): Promise<LoadedSpeechModel> {
        const release = load(path);
        return {
          release,
          transcribe(samples, language) {
            const [start, end] = decodeSpan(samples);
            calls.push(`${path} ${language} ${start}-${end}`);
            context.whileListening();
            const heard = language === 'auto' ? languages[asked++ % languages.length] : language;
            return { stop() {}, result: Promise.resolve({ language: heard, segments: context.hear({ start, end }) }) };
          },
        };
      },
    },
  });
  return { service, native, sound, repository, calls, saved, row, context, most: () => most, loaded: () => loaded };
}

beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));

it('transcribes window by window, in the chosen language, with one model at a time', async () => {
  const { service, calls, saved, row, sound, most, loaded } = setup();
  await service.start('m');
  expect(calls).toEqual([
    'load detector',
    'free memory',
    'load base',
    'base auto 800-15800',
    'load ivrit',
    'ivrit he 800-20200',
    'ivrit he 21800-45200',
  ]);
  expect(saved.map(({ text }) => text)).toEqual(['from 800', 'from 21800']);
  expect(row).toMatchObject({ status: 'done', transcribedMs: 50_000 });
  expect(service.getJob()).toMatchObject({ step: 'ended', problem: null });
  expect([most(), loaded(), isTranscribing()]).toEqual([1, 0, false]);
  expect(sound.remove).toHaveBeenCalled();
});

it('writes nothing for silence, and does not even load the models', async () => {
  const { service, calls, saved, row } = setup({ speech: [] });
  await service.start('m');
  expect(calls).toEqual(['load detector']);
  expect(saved).toEqual([]);
  expect(row.status).toBe('done');
});

it('listens again to what was skipped', async () => {
  const { service, saved, context } = setup({ speech: [{ start: 1000, end: 20_000 }] });
  context.hear = ({ start }) =>
    start === 800 ? [{ start: 0, end: 5000, text: 'first' }, { start: 9000, end: 19_400, text: 'last' }] : [{ start: 0, end: 3000, text: 'between' }];
  await service.start('m');
  expect(saved.map(({ text }) => text)).toEqual(['first', 'between', 'last']);
});

it('says when another language is spoken, before writing anything', async () => {
  const { service, repository } = setup({ languages: ['ru', 'en', 'ru'], speech: [0, 1, 2].map((n) => ({ start: n * 30_000, end: n * 30_000 + 25_000 })), length: 90_000 });
  await service.start('m');
  expect(service.getJob()).toMatchObject({ problem: 'other-language', heard: 'ru' });
  expect(repository.append).not.toHaveBeenCalled();
  await service.start('m', { anyLanguage: true });
  expect(service.getJob()?.problem).toBeNull();
});

it('is not misled by one wrong guess', async () => {
  const { service, row } = setup({ languages: ['ar', 'he'] });
  await service.start('m');
  expect(row.status).toBe('done');
});

it('keeps finished parts when stopped, and continues there', async () => {
  const { service, saved, row, context, calls, loaded } = setup();
  let count = 0;
  context.whileListening = () => {
    if (++count === 3) service.stop();
  };
  await service.start('m');
  expect(service.getJob()).toMatchObject({ step: 'ended', problem: null });
  expect(row).toMatchObject({ status: 'partial', transcribedMs: 20_200 });
  expect(loaded()).toBe(0);
  calls.length = 0;
  await service.start('m');
  expect(calls.filter((call) => call.startsWith('ivrit'))).toEqual(['ivrit he 21800-45200']);
  expect(calls).not.toContain('load base');
  expect(saved.map(({ text }) => text)).toEqual(['from 800', 'from 21800']);
  expect(row.status).toBe('done');
});

it('stops while the file is read', async () => {
  const { service, native, calls } = setup();
  native.decode.mockImplementation(async () => {
    service.stop();
    return null;
  });
  await service.start('m');
  expect(native.cancelDecoding).toHaveBeenCalled();
  expect(calls).toEqual([]);
  expect(service.getJob()?.problem).toBeNull();
});

it.each([
  ['ERR_NO_AUDIO', 'no-audio'],
  ['ERR_UNSUPPORTED_AUDIO', 'unsupported-audio'],
  ['ERR_NO_SPACE', 'no-space'],
  ['ERR_PROTECTED', 'protected'],
  ['OTHER', 'failed'],
])('explains %s', async (code, problem) => {
  const { service, native, sound, row } = setup();
  native.decode.mockRejectedValue(Object.assign(new Error(), { code }));
  await service.start('m');
  expect(service.getJob()?.problem).toBe(problem);
  expect(sound.remove).toHaveBeenCalled();
  expect(row.status).toBe('none');
  expect(service.isRunning()).toBe(false);
});

it('needs the file and the models', async () => {
  const { service, context } = setup();
  context.paths = null;
  await service.start('m');
  expect(service.getJob()?.problem).toBe('model-missing');
  context.exists = false;
  await service.start('m');
  expect(service.getJob()?.problem).toBe('file-missing');
});

it('does one file at a time, and none that is done', async () => {
  const { service, native, row } = setup();
  const first = service.start('m');
  expect(isTranscribing()).toBe(true);
  await service.start('m');
  await first;
  expect(native.decode).toHaveBeenCalledTimes(1);
  expect(row.status).toBe('done');
  await service.start('m');
  expect(native.decode).toHaveBeenCalledTimes(1);
});
