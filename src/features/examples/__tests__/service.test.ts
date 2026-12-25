import {
  createExampleService,
  IDLE_MS,
  MODEL,
  type Completion,
  type LoadedModel,
  type NativeModelFiles,
} from '../service';

const GOOD = 'הכלב ישן ליד הדלת.';
const answer = (word: string, sentence: string) =>
  `English: A sentence.\nHebrew with ${word}: ${sentence}`;

/** `outputs` are what the model answers, in order. The last one repeats. */
function setup({
  outputs = [answer('כלב', GOOD)],
  downloaded = true,
  connection = 'wifi' as 'none' | 'wifi' | 'other',
} = {}) {
  let onProgress = (_: { progress: number }) => {};
  const native = {
    getModelPath: jest.fn(async () => (downloaded ? '/model.gguf' : null)),
    downloadModel: jest.fn(async (): Promise<boolean> => {
      onProgress({ progress: 0.5 });
      downloaded = true;
      return true;
    }),
    cancelDownload: jest.fn(),
    deleteModel: jest.fn(async () => {
      downloaded = false;
    }),
    addListener: jest.fn((_event, listener) => {
      onProgress = listener;
      return { remove: jest.fn() };
    }),
  } satisfies NativeModelFiles;
  let index = 0;
  const model = {
    complete: jest.fn(
      async (_: Completion) => outputs[Math.min(index++, outputs.length - 1)]
    ),
    stop: jest.fn(),
    release: jest.fn(async () => {}),
  } satisfies LoadedModel;
  const load = jest.fn(async (_path: string): Promise<LoadedModel> => model);
  return { native, model, load, service: createExampleService(native, load, () => connection) };
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('generating', () => {
  it('returns one sentence with bounded output', async () => {
    const { service, model, load } = setup();
    expect(await service.generate('כלב', 'dog')).toMatchObject({ sentence: GOOD, usesWord: true });
    expect(load).toHaveBeenCalledWith('/model.gguf');
    expect(model.complete).toHaveBeenCalledTimes(1);
    expect(model.complete.mock.calls[0][0].maxTokens).toBeLessThanOrEqual(120);
  });

  it('tries again after unusable output and when the word is missing', async () => {
    const { service, model } = setup({
      outputs: ['{"broken', answer('כלב', 'החתול ישן ליד הדלת.'), answer('כלב', GOOD)],
    });
    expect(await service.generate('כלב', 'dog')).toMatchObject({ sentence: GOOD, usesWord: true });
    expect(model.complete).toHaveBeenCalledTimes(3);
  });

  it('marks a sentence in which the word was never found', async () => {
    const sentence = 'החתול ישן ליד הדלת.';
    const { service } = setup({ outputs: [answer('כלב', sentence)] });
    expect(await service.generate('כלב', 'dog')).toMatchObject({ sentence, usesWord: false });
  });

  it('does not return the text around the word as its example', async () => {
    const { service } = setup({ outputs: [answer('כלב', GOOD), answer('כלב', 'יש לי כלב קטן.')] });
    const example = await service.generate('כלב', 'dog', { context: `אתמול: ${GOOD}` });
    expect(example.sentence).toBe('יש לי כלב קטן.');
  });

  it.each([[['']], [['English: A dog.']], [[answer('כלב', 'dog dog dog.')]]])(
    'reports output that is never usable: %j',
    async (outputs) => {
      const { service, model } = setup({ outputs });
      await expect(service.generate('כלב', 'dog')).rejects.toMatchObject({ code: 'no-sentence' });
      expect(model.complete).toHaveBeenCalledTimes(3);
    }
  );

  it('refuses texts it cannot use without loading the model', async () => {
    const { service, load } = setup();
    await expect(service.generate('dog', 'dog')).rejects.toMatchObject({ code: 'no-hebrew' });
    await expect(service.generate('כלב '.repeat(50), '')).rejects.toMatchObject({
      code: 'too-long',
    });
    expect(load).not.toHaveBeenCalled();
  });

  it('reports a missing model, and a build without one', async () => {
    const { service } = setup({ downloaded: false });
    await expect(service.generate('כלב', 'dog')).rejects.toMatchObject({ code: 'model-missing' });
    expect(service.getState().model).toBe('missing');
    const none = createExampleService(null, jest.fn(), () => 'wifi');
    expect(none.getState().model).toBe('unsupported');
    await expect(none.generate('כלב', 'dog')).rejects.toMatchObject({ code: 'unsupported' });
  });

  it('recovers after the model crashed', async () => {
    const { service, model, load } = setup();
    model.complete.mockRejectedValueOnce(new Error('native'));
    await expect(service.generate('כלב', 'dog')).rejects.toMatchObject({ code: 'failed' });
    expect(model.release).toHaveBeenCalledTimes(1);
    expect((await service.generate('כלב', 'dog')).sentence).toBe(GOOD);
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe('running', () => {
  it('writes one sentence at a time with one loaded model', async () => {
    const { service, model, load } = setup();
    let active = 0;
    let most = 0;
    model.complete.mockImplementation(async () => {
      most = Math.max(most, ++active);
      await Promise.resolve();
      active--;
      return answer('כלב', GOOD);
    });
    await Promise.all([1, 2, 3].map(() => service.generate('כלב', 'dog')));
    expect(most).toBe(1);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('stops the model when cancelled, and goes on with the next request', async () => {
    const { service, model } = setup();
    const controller = new AbortController();
    let finish = (_: string) => {};
    model.complete.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    model.stop.mockImplementation(() => finish('English: A d'));
    const first = service.generate('כלב', 'dog', { signal: controller.signal });
    const second = service.generate('כלב', 'dog');
    await jest.advanceTimersByTimeAsync(0);
    controller.abort();
    await expect(first).rejects.toMatchObject({ code: 'cancelled' });
    expect(model.stop).toHaveBeenCalledTimes(1);
    expect((await second).sentence).toBe(GOOD);
  });

  it('does not start a request that was cancelled while waiting', async () => {
    const { service, load } = setup();
    const controller = new AbortController();
    controller.abort();
    await expect(
      service.generate('כלב', 'dog', { signal: controller.signal })
    ).rejects.toMatchObject({ code: 'cancelled' });
    expect(load).not.toHaveBeenCalled();
  });

  it('frees the memory when idle, but not between sentences', async () => {
    const { service, model, load } = setup();
    await service.generate('כלב', 'dog');
    await jest.advanceTimersByTimeAsync(IDLE_MS - 1);
    await service.generate('כלב', 'dog');
    await jest.advanceTimersByTimeAsync(IDLE_MS - 1);
    expect(model.release).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(model.release).toHaveBeenCalledTimes(1);
    await service.generate('כלב', 'dog');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('releases the model before deleting it', async () => {
    const { service, model, native } = setup();
    await service.generate('כלב', 'dog');
    await service.deleteModel();
    expect(model.release.mock.invocationCallOrder[0]).toBeLessThan(
      native.deleteModel.mock.invocationCallOrder[0]
    );
    expect(service.getState().model).toBe('missing');
  });
});

describe('downloading', () => {
  it('downloads the pinned file and reports progress', async () => {
    const { service, native } = setup({ downloaded: false });
    const progress: number[] = [];
    service.subscribe(() => progress.push(service.getState().progress));
    await service.download({ wifiOnly: true });
    expect(native.downloadModel).toHaveBeenCalledWith(MODEL.url, MODEL.sha256, MODEL.bytes);
    expect(MODEL.url).toMatch(/\/resolve\/[0-9a-f]{40}\//);
    expect(progress).toContain(0.5);
    expect(service.getState()).toMatchObject({ model: 'ready', problem: null });
  });

  it.each([
    ['none', 'offline'],
    ['other', 'wifi-required'],
  ] as const)('does not start on connection "%s"', async (connection, problem) => {
    const { service, native } = setup({ downloaded: false, connection });
    await service.download({ wifiOnly: true });
    expect(service.getState()).toMatchObject({ model: 'missing', problem });
    expect(native.downloadModel).not.toHaveBeenCalled();
  });

  it.each([
    ['ERR_NO_SPACE', 'no-space'],
    ['ERR_MODEL_CORRUPT', 'corrupt'],
    ['ERR_OFFLINE', 'offline'],
    ['ERR_DOWNLOAD', 'failed'],
  ])('explains %s', async (code, problem) => {
    const { service, native } = setup({ downloaded: false });
    native.downloadModel.mockRejectedValueOnce(Object.assign(new Error(code), { code }));
    await service.download({ wifiOnly: true });
    expect(service.getState()).toMatchObject({ model: 'missing', problem });
  });

  it('can be cancelled', async () => {
    const { service, native } = setup({ downloaded: false });
    let finish = (_: boolean) => {};
    native.downloadModel.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    native.cancelDownload.mockImplementation(() => finish(false));
    const download = service.download({ wifiOnly: true });
    service.cancelDownload();
    await download;
    expect(service.getState()).toMatchObject({ model: 'missing', problem: null });
  });
});
