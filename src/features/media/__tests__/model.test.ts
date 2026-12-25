import type { NativeModelFiles } from '@/features/examples/service';

import { createSpeechModel } from '../model';
import { DOWNLOAD_BYTES, LANGUAGE_MODEL, MODEL } from '../model-file';

function setup(connection: 'none' | 'wifi' | 'other' = 'wifi') {
  const present = new Set<string>();
  let report: (event: { progress: number }) => void = () => {};
  const context = { connection, during: (_: string) => {} };
  const native = {
    getModelPath: jest.fn(async (sha: string) => (present.has(sha) ? `/${sha}` : null)),
    downloadModel: jest.fn(async (_url: string, sha: string) => {
      report({ progress: 0.5 });
      context.during(sha);
      present.add(sha);
      return true;
    }),
    cancelDownload: jest.fn(),
    deleteModel: jest.fn(async () => present.clear()),
    addListener: (_: string, listener: typeof report) => {
      report = listener;
      return { remove() {} };
    },
  };
  const model = createSpeechModel(native as unknown as NativeModelFiles, () => context.connection);
  return { model, native, context, present };
}

it('is ready only with both files', async () => {
  const { model, present } = setup();
  await model.refresh();
  expect(model.getState().model).toBe('missing');
  present.add(LANGUAGE_MODEL.sha256);
  expect(await model.getPaths()).toBeNull();
  present.add(MODEL.sha256);
  await model.refresh();
  expect(model.getState().model).toBe('ready');
  expect(await model.getPaths()).toEqual({ language: `/${LANGUAGE_MODEL.sha256}`, speech: `/${MODEL.sha256}` });
  await model.remove();
  expect(model.getState().model).toBe('missing');
});

it('reports the progress of both together', async () => {
  const { model } = setup();
  const seen: number[] = [];
  model.subscribe(() => seen.push(model.getState().progress));
  await model.download({ wifiOnly: true });
  expect(model.getState().model).toBe('ready');
  expect(seen).toContain((LANGUAGE_MODEL.bytes + MODEL.bytes / 2) / DOWNLOAD_BYTES);
  expect([...seen].sort((a, b) => a - b)).toEqual(seen);
});

it('does not go on over mobile data when Wi-Fi ends between the files', async () => {
  const { model, native, context } = setup();
  context.during = () => {
    context.connection = 'other';
  };
  await model.download({ wifiOnly: true });
  expect(native.downloadModel).toHaveBeenCalledTimes(1);
  expect(model.getState()).toMatchObject({ model: 'missing', problem: 'wifi-required' });
});

it('can be cancelled, also just as one file is done', async () => {
  const { model, native, context } = setup();
  context.during = () => model.cancelDownload();
  await model.download({ wifiOnly: true });
  expect(native.downloadModel).toHaveBeenCalledTimes(1);
  expect(model.getState()).toMatchObject({ model: 'missing', problem: null });
});

it.each([
  ['none', 'offline'],
  ['other', 'wifi-required'],
] as const)('needs a connection (%s)', async (connection, problem) => {
  const { model, native } = setup(connection);
  await model.download({ wifiOnly: true });
  expect(native.downloadModel).not.toHaveBeenCalled();
  expect(model.getState().problem).toBe(problem);
});

it('explains a full phone', async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  const { model, native } = setup();
  native.downloadModel.mockRejectedValue(Object.assign(new Error(), { code: 'ERR_NO_SPACE' }));
  await model.download({ wifiOnly: true });
  expect(model.getState()).toMatchObject({ model: 'missing', problem: 'no-space' });
});
