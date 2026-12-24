import { canTranslateInto } from '../draft-fields';
import { createTranslationService, type NativeTranslator } from '../service';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

/** A fake of the native module. This does not show that ML Kit itself works. */
function setup(overrides: Partial<NativeTranslator> = {}, downloaded = true) {
  const native = {
    isModelDownloaded: jest.fn(async () => downloaded),
    downloadModel: jest.fn(async () => {}),
    translate: jest.fn(async (text: string) => `[${text}]`),
    getConnection: jest.fn((): 'none' | 'wifi' | 'other' => 'wifi'),
    ...overrides,
  };
  return { native, service: createTranslationService(native) };
}

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('without the native module', () => {
  it('is unsupported and never throws outside translate', async () => {
    const service = createTranslationService(null);
    await service.refresh();
    await service.download({ wifiOnly: false });
    expect(service.getState()).toEqual({ model: 'unsupported', problem: null });
    await expect(service.translate('שלום', 'he', 'en')).rejects.toMatchObject({
      code: 'unsupported',
    });
  });
});

describe('download', () => {
  it('goes from missing through downloading to ready, once', async () => {
    const pending = deferred<void>();
    const { native, service } = setup({ downloadModel: jest.fn(() => pending.promise) }, false);
    await service.refresh();
    expect(service.getState().model).toBe('missing');

    const seen: string[] = [];
    service.subscribe(() => seen.push(service.getState().model));
    const first = service.download({ wifiOnly: true });
    await service.download({ wifiOnly: true });
    await service.refresh();
    expect(service.getState().model).toBe('downloading');
    pending.resolve();
    await first;
    expect(seen).toEqual(['downloading', 'ready']);
    expect(native.downloadModel).toHaveBeenCalledTimes(1);
    expect(native.downloadModel).toHaveBeenCalledWith(true);
  });

  it.each([
    ['none', false, 'offline'],
    ['none', true, 'offline'],
    ['other', true, 'wifi-required'],
  ] as const)('connection %s, Wi-Fi only %s: %s', async (connection, wifiOnly, problem) => {
    const { native, service } = setup({ getConnection: () => connection }, false);
    await service.download({ wifiOnly });
    expect(service.getState()).toEqual({ model: 'missing', problem });
    expect(native.downloadModel).not.toHaveBeenCalled();
  });

  it('uses mobile data when allowed', async () => {
    const { service } = setup({ getConnection: () => 'other' }, false);
    await service.download({ wifiOnly: false });
    expect(service.getState().model).toBe('ready');
  });

  it('reports a failure and can be retried', async () => {
    const downloadModel = jest.fn(async () => {}).mockRejectedValueOnce(new Error('disk full'));
    const { service } = setup({ downloadModel }, false);
    await service.download({ wifiOnly: false });
    expect(service.getState()).toEqual({ model: 'missing', problem: 'failed' });
    await service.download({ wifiOnly: false });
    expect(service.getState()).toEqual({ model: 'ready', problem: null });
  });

  it('ignores the outcome of a cancelled download', async () => {
    const pending = deferred<void>();
    const { service } = setup({ downloadModel: () => pending.promise }, false);
    const download = service.download({ wifiOnly: false });
    service.cancelDownload();
    pending.reject(new Error('late'));
    await download;
    expect(service.getState()).toEqual({ model: 'missing', problem: null });
  });
});

describe('translate', () => {
  it('passes on the trimmed text and the direction', async () => {
    const { native, service } = setup();
    await expect(service.translate(' שלום ', 'he', 'en')).resolves.toBe('[שלום]');
    expect(native.translate).toHaveBeenCalledWith('שלום', 'he', 'en');
  });

  it('does not start without the model', async () => {
    const { native, service } = setup({}, false);
    await expect(service.translate('book', 'en', 'he')).rejects.toMatchObject({
      code: 'model-missing',
    });
    expect(native.translate).not.toHaveBeenCalled();
  });

  it('discards the result when aborted', async () => {
    const pending = deferred<string>();
    const { service } = setup({ translate: () => pending.promise });
    const controller = new AbortController();
    const result = service.translate('book', 'en', 'he', controller.signal);
    controller.abort();
    pending.resolve('ספר');
    await expect(result).rejects.toMatchObject({ code: 'cancelled' });
  });

  it('tells a failed translation from a model that disappeared', async () => {
    const translate = jest.fn(async () => Promise.reject(new Error('native')));
    await expect(setup({ translate }).service.translate('a', 'en', 'he')).rejects.toMatchObject({
      code: 'failed',
    });

    const isModelDownloaded = jest.fn(async () => false).mockResolvedValueOnce(true);
    const { service } = setup({ translate, isModelDownloaded });
    await expect(service.translate('a', 'en', 'he')).rejects.toMatchObject({
      code: 'model-missing',
    });
    expect(service.getState().model).toBe('missing');
  });

  it('treats an empty result as a failure', async () => {
    const { service } = setup({ translate: async () => ' ' });
    await expect(service.translate('a', 'en', 'he')).rejects.toMatchObject({ code: 'failed' });
  });
});

describe('canTranslateInto', () => {
  const draft = { hebrew: 'ספר', english: 'book', exampleHebrew: 'קראתי.', exampleEnglish: '' };

  it('needs text to translate', () => {
    expect(canTranslateInto(draft, 'exampleHebrew')).toBe(false);
    expect(canTranslateInto({ ...draft, hebrew: ' ' }, 'english')).toBe(false);
  });

  it('allows retranslating words but never replaces an example', () => {
    expect(canTranslateInto(draft, 'english')).toBe(true);
    expect(canTranslateInto(draft, 'exampleEnglish')).toBe(true);
    expect(canTranslateInto({ ...draft, exampleEnglish: 'Mine' }, 'exampleEnglish')).toBe(false);
  });
});
