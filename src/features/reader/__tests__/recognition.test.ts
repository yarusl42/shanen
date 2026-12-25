import type { NativePdf, RecognizedPage } from '../pdf/native';
import { createRecognitionService, LANGUAGE_FILES, textToBlocks, toText } from '../pdf/recognition';

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

/** "|" starts a paragraph and "/" a line. */
const page = (text: string, confidence = 90): RecognizedPage => ({
  width: 1,
  height: 1,
  words: text.split(' ').map((word) => ({
    text: word.replace(/^[|/]/, ''),
    confidence,
    box: [0, 0, 1, 1],
    line: /^[|/]/.test(word),
    paragraph: word.startsWith('|'),
  })),
});

const failure = (code: string) => Object.assign(new Error(code), { code });

function setup(connection: 'none' | 'wifi' | 'other' = 'wifi') {
  const files = new Set<string>();
  let onProgress: ((event: { bytes: number }) => void) | null = null;
  const native = {
    hasLanguage: jest.fn(async (name: string) => files.has(name)),
    downloadLanguage: jest.fn(async (name: string, _url: string, _sha256: string) => {
      onProgress?.({ bytes: LANGUAGE_FILES.find((file) => file.name === name)!.bytes });
      files.add(name);
      return true;
    }),
    cancelDownload: jest.fn(),
    deleteLanguages: jest.fn(async () => files.clear()),
    recognizePage: jest.fn(async (_path: string, index: number, _languages: string) => JSON.stringify(page(`|עמוד ${index}`))),
    stopRecognition: jest.fn(),
    releaseRecognizer: jest.fn(async () => {}),
    closeDocument: jest.fn(async () => {}),
    addListener: (_: string, listener: (event: { bytes: number }) => void) => {
      onProgress = listener;
      return { remove: () => { onProgress = null; } };
    },
  };
  const service = createRecognitionService(native as unknown as NativePdf, () => connection);
  return { native, files, service };
}

describe('recognized text', () => {
  it('joins lines, keeps paragraphs and drops direction marks', () => {
    expect(toText(page('|שלום \u200Fעולם\u200E /טוב |The light- /house was /old'))).toEqual({
      text: 'שלום עולם טוב\n\nThe lighthouse was old',
      confidence: 90,
    });
  });
  it('averages the confidence by letters', () => {
    const mixed = { ...page('|אבג'), words: [...page('|אבג', 90).words, ...page('ד', 50).words] };
    expect(toText(mixed).confidence).toBe(80);
  });
  it('drops specks and pictures', () => {
    expect(toText({ ...page(''), words: [...page('|~- .', 40).words, ...page('|אבג', 12).words, ...page('|סוף', 70).words] })).toEqual({
      text: 'סוף',
      confidence: 70,
    });
    expect(toText({ width: 1, height: 1, words: [] })).toEqual({ text: '', confidence: 0 });
  });
  it('becomes one block per paragraph', () => {
    expect(textToBlocks(' שלום עולם \n \nHello\n\n\n12\n', 4)).toMatchObject([
      { text: 'שלום עולם', direction: 'rtl', source: 'page 4, recognized' },
      { text: 'Hello', direction: 'ltr' },
      { text: '12', direction: 'rtl' },
    ]);
  });
});

describe('language files', () => {
  it('come from fixed versions with checksums', () => {
    LANGUAGE_FILES.forEach(({ url, sha256 }) => {
      expect(url).toMatch(/^https:\/\/raw\.githubusercontent\.com\/tesseract-ocr\/[a-z_]+\/[0-9a-f]{40}\//);
      expect(sha256).toMatch(/^[0-9a-f]{64}$/);
    });
  });
  it('are downloaded once, both of them', async () => {
    const { native, files, service } = setup();
    files.add('heb');
    await service.refresh();
    expect(service.getState().model).toBe('missing');
    const seen: number[] = [];
    service.subscribe(() => seen.push(service.getState().progress));
    await service.download({ wifiOnly: true });
    expect(native.downloadLanguage.mock.calls.map(([name]) => name)).toEqual(['eng']);
    expect(service.getState()).toMatchObject({ model: 'ready', problem: null });
    expect(Math.max(...seen)).toBeCloseTo(1);
    await service.deleteFiles();
    expect(service.getState().model).toBe('missing');
  });
  it.each([['none', false, 'offline'], ['other', true, 'wifi-required']] as const)(
    'are not fetched when the connection does not allow it: %s',
    async (connection, wifiOnly, problem) => {
      const { native, service } = setup(connection);
      await service.download({ wifiOnly });
      expect(service.getState()).toMatchObject({ model: 'missing', problem });
      expect(native.downloadLanguage).not.toHaveBeenCalled();
    }
  );
  it.each([['ERR_NO_SPACE', 'no-space'], ['ERR_MODEL_CORRUPT', 'corrupt'], ['ERR_OFFLINE', 'offline'], ['ERR_DOWNLOAD', 'failed']])(
    'report %s',
    async (code, problem) => {
      const { native, service } = setup();
      native.downloadLanguage.mockRejectedValueOnce(failure(code));
      await service.download({ wifiOnly: true });
      expect(service.getState()).toMatchObject({ model: 'missing', problem });
    }
  );
  it('stay missing after cancelling', async () => {
    const { native, service } = setup();
    native.downloadLanguage.mockResolvedValueOnce(false);
    await service.download({ wifiOnly: true });
    expect(native.downloadLanguage).toHaveBeenCalledTimes(1);
    expect(service.getState()).toMatchObject({ model: 'missing', problem: null });
  });
  it('are not offered without the native module', () => {
    expect(createRecognitionService(null, () => 'wifi').getState().model).toBe('unsupported');
  });
});

describe('recognize', () => {
  const run = (
    service: ReturnType<typeof setup>['service'],
    pages: number[],
    controller = new AbortController(),
    onStart?: (page: number) => void
  ) => {
    const results: [number, string][] = [];
    return service
      .recognize('/x', pages, 'heb+eng', {
        signal: controller.signal,
        onStart,
        onResult: (number, { text }) => results.push([number, text]),
      })
      .then((failed) => ({ failed, results }));
  };

  it('reads one page after another and frees the memory', async () => {
    const { native, service } = setup();
    let running = 0;
    native.recognizePage.mockImplementation(async (_path, index) => {
      expect(++running).toBe(1);
      await Promise.resolve();
      running--;
      return JSON.stringify(page(`|עמוד ${index}`));
    });
    expect(await run(service, [2, 5])).toEqual({ failed: [], results: [[2, 'עמוד 1'], [5, 'עמוד 4']] });
    expect(native.releaseRecognizer).toHaveBeenCalledTimes(1);
    expect(native.closeDocument).toHaveBeenCalledTimes(1);
  });
  it('goes on after a page that fails', async () => {
    const { native, service } = setup();
    native.recognizePage.mockRejectedValueOnce(failure('ERR_PDF'));
    expect(await run(service, [1, 2])).toEqual({ failed: [1], results: [[2, 'עמוד 1']] });
  });
  it('keeps finished pages when stopped, but not the one it was at', async () => {
    const { native, service } = setup();
    const controller = new AbortController();
    const result = await run(service, [1, 2, 3], controller, (number) => number === 2 && controller.abort());
    expect(result).toEqual({ failed: [], results: [[1, 'עמוד 0']] });
    expect(native.stopRecognition).toHaveBeenCalled();
    expect(native.releaseRecognizer).toHaveBeenCalled();
  });
  it('notices when the language files are gone', async () => {
    const { native, service } = setup();
    native.recognizePage.mockRejectedValue(failure('ERR_MODEL_MISSING'));
    expect((await run(service, [1, 2])).failed).toEqual([1, 2]);
    expect(native.recognizePage).toHaveBeenCalledTimes(1);
    expect(service.getState().model).toBe('missing');
  });
});
