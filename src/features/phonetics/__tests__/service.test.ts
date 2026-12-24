import { findInContext } from '../analysis';
import { prepareText, type Prediction } from '../model';
import reference from '../reference.json';
import { createPhoneticsService, MODEL, type NativePhonetics } from '../service';

const key = (ids: number[]) => ids.join();
const predictions = new Map<string, Prediction>(
  reference.map(({ ids, niqqud, shin, marks }) => [key(ids), { niqqud, shin, marks }])
);

/** Answers with the saved predictions of the real model. */
function setup({ downloaded = true, connection = 'wifi' as 'none' | 'wifi' | 'other' } = {}) {
  let onProgress = (_: { progress: number }) => {};
  const native = {
    isModelDownloaded: jest.fn(async () => downloaded),
    downloadModel: jest.fn(async (): Promise<boolean> => {
      onProgress({ progress: 0.5 });
      downloaded = true;
      return true;
    }),
    cancelDownload: jest.fn(),
    deleteModel: jest.fn(async () => {
      downloaded = false;
    }),
    analyze: jest.fn(async (_sha: string, ids: number[]) => {
      const prediction = predictions.get(key(ids));
      if (!prediction) throw new Error('No saved prediction');
      return prediction;
    }),
    addListener: jest.fn((_event, listener) => {
      onProgress = listener;
      return { remove: jest.fn() };
    }),
  } satisfies NativePhonetics;
  return { native, service: createPhoneticsService(native, () => connection) };
}

beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

describe('generating', () => {
  it('adds niqqud and the pronunciation with one run of the model', async () => {
    const { native, service } = setup();
    expect(await service.addNiqqud('כלב')).toBe('כֶּלֶב'.normalize('NFC'));
    expect(await service.phoneticTransliteration('כלב')).toBe('kélev');
    expect(native.analyze).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['שלום', 'shalóm'],
    ['כל', 'kol'],
    ['תשובה', 'tshuvá'],
    ["צ'יפס", 'chips'],
    ["ג'ירפה", 'jirpá'],
    ['צוואר', 'tsavár'],
    ['ארוחה', 'arukhá'],
    ['לאומי', "le'umí"],
    ['רוח', 'rúakh'],
    ['תל-אביב', 'tel-avív'],
    ['אני אוהב pizza ו-SMS!', 'aní ohév pizza ve-SMS!'],
    ['"שלום", אמר הילד.', '"shalóm", amár hayéled.'],
    ['יש לי 3 ילדים (קטנים) - וכלב.', 'yesh li 3 yeladím (ktaním) - vekhelév.'],
  ])('spells %s as %s', async (text, latin) => {
    expect(await setup().service.phoneticTransliteration(text)).toBe(latin);
  });

  it('keeps the text and the place of every word', async () => {
    const { service } = setup();
    for (const { text } of reference) {
      const { words, niqqud } = await service.analyze(text);
      let end = 0;
      for (const word of words) {
        expect(text.slice(word.start, word.end)).toBe(word.text);
        expect(word.start).toBeGreaterThanOrEqual(end);
        expect(text.slice(end, word.start)).not.toMatch(/[\u05D0-\u05EA]/);
        end = word.end;
      }
      const plain = (value: string) => value.replace(/[\u05B0-\u05C7]/g, '');
      expect(plain(niqqud)).toBe(plain(text));
    }
  });

  it('ignores niqqud in the text but keeps maqaf', async () => {
    const { service } = setup();
    expect(await service.addNiqqud('שְלום')).toBe('שָׁלוֹם'.normalize('NFC'));
    const { niqqud, phonetic, words } = await service.analyze('תל־אביב');
    expect([niqqud, phonetic]).toEqual(['תֵּל־אָבִיב'.normalize('NFC'), 'tel-avív']);
    expect(words.map((word) => word.text)).toEqual(['תל', 'אביב']);
  });

  it('uses a sentence with the word as context', async () => {
    const { service } = setup();
    const context = 'הוא שם את הספר שם.';
    expect(await service.addNiqqud('שם', { context })).toBe('שָׂם'.normalize('NFC'));
    const sentence = 'הלכתי לספר להסתפר.';
    expect(await service.phoneticTransliteration('לספר', { context: sentence })).toBe('lesáper');
    // The sentence does not have this word by itself, so it is no help.
    expect(await service.phoneticTransliteration('ספר', { context: sentence })).toBe('séfer');
  });

  it('reports text it cannot use', async () => {
    const { service } = setup();
    await expect(service.addNiqqud('dog')).rejects.toMatchObject({ code: 'no-hebrew' });
    await expect(service.addNiqqud('א'.repeat(600))).rejects.toMatchObject({ code: 'too-long' });
    await expect(service.addNiqqud('אבגד')).rejects.toMatchObject({ code: 'failed' });
  });

  it('discards the result after cancelling', async () => {
    const { service } = setup();
    const controller = new AbortController();
    const result = service.addNiqqud('כלב', { signal: controller.signal });
    controller.abort();
    await expect(result).rejects.toMatchObject({ code: 'cancelled' });
  });
});

describe('the model', () => {
  it('is needed for generating, and never downloaded without being asked', async () => {
    const { native, service } = setup({ downloaded: false });
    await expect(service.addNiqqud('כלב')).rejects.toMatchObject({ code: 'model-missing' });
    expect(native.downloadModel).not.toHaveBeenCalled();
    const unsupported = createPhoneticsService(null, () => 'wifi');
    await expect(unsupported.addNiqqud('כלב')).rejects.toMatchObject({ code: 'unsupported' });
  });

  it('is downloaded with progress', async () => {
    const { native, service } = setup({ downloaded: false });
    await service.refresh();
    const progress: number[] = [];
    service.subscribe(() => progress.push(service.getState().progress));
    await service.download({ wifiOnly: true });
    expect(native.downloadModel).toHaveBeenCalledWith(MODEL.url, MODEL.sha256, MODEL.bytes);
    expect(progress).toContain(0.5);
    expect(service.getState()).toMatchObject({ model: 'ready', problem: null });
  });

  it.each([
    ['none', 'offline'],
    ['other', 'wifi-required'],
  ] as const)('is not downloaded over the connection %s', async (connection, problem) => {
    const { native, service } = setup({ downloaded: false, connection });
    await service.download({ wifiOnly: true });
    expect(service.getState()).toMatchObject({ model: 'missing', problem });
    expect(native.downloadModel).not.toHaveBeenCalled();
  });

  it.each([
    ['ERR_NO_SPACE', 'no-space'],
    ['ERR_MODEL_CORRUPT', 'corrupt'],
    ['ERR_UNEXPECTED', 'failed'],
  ])('reports %s and can be tried again', async (code, problem) => {
    const { native, service } = setup({ downloaded: false });
    native.downloadModel.mockRejectedValueOnce(Object.assign(new Error(), { code }));
    await service.download({ wifiOnly: false });
    expect(service.getState()).toMatchObject({ model: 'missing', problem });
    await service.download({ wifiOnly: false });
    expect(service.getState()).toMatchObject({ model: 'ready', problem: null });
  });

  it('is missing without an error after cancelling', async () => {
    const { native, service } = setup({ downloaded: false });
    native.downloadModel.mockResolvedValueOnce(false);
    await service.download({ wifiOnly: false });
    expect(service.getState()).toMatchObject({ model: 'missing', problem: null });
  });

  it('can be deleted', async () => {
    const { service } = setup();
    await service.addNiqqud('כלב');
    await service.deleteModel();
    await expect(service.addNiqqud('כלב')).rejects.toMatchObject({ code: 'model-missing' });
  });
});

describe('prepareText', () => {
  it('makes one token of a run of foreign characters', () => {
    expect(prepareText('א🙂🙂éב').ids).toEqual([1, 209, 0, 210, 2]);
    expect(prepareText('אSב').ids).toEqual([1, 209, 96, 210, 2]);
  });
});

describe('findInContext', () => {
  it.each([
    ['ספר', 'קראתי סֵפֶר טוב', { start: 6, end: 11 }],
    ['בית ספר', 'זה בית ספר.', { start: 3, end: 10 }],
    ['ספר', 'הספר שלי', null],
    ['ספר', '', null],
  ])('finds %s in %s', (text, context, place) => {
    expect(findInContext(text, context)).toEqual(place);
  });
});
