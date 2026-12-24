import { analyze, findInContext, type Analysis } from './analysis';
import { MAX_TOKENS, prepareText, type Prediction } from './model';

/** The exact file the reference data in reference.json was made with. */
export const MODEL = {
  url: 'https://huggingface.co/Phonikud/phonikud-onnx/resolve/b806189fe1fc0085b1012b7560ffb5e8ecfd72a2/phonikud-1.0.int8.onnx',
  sha256: '113afb58d3140502aa1e7691cdc6b240b56cf97e5852fc870e1a7fb5a400dd62',
  bytes: 307_844_158,
};

/** Saved with generated forms. Raise the last number when the rules or the spelling change. */
export const GENERATOR_VERSION = 'phonikud-1.0-int8/1';

/** The part of the native module the service needs. Replaced by a fake in tests. */
export type NativePhonetics = {
  isModelDownloaded(sha256: string): Promise<boolean>;
  /** Continues an interrupted download. Resolves to false when cancelled. */
  downloadModel(url: string, sha256: string, bytes: number): Promise<boolean>;
  cancelDownload(): void;
  deleteModel(): Promise<void>;
  analyze(sha256: string, ids: number[]): Promise<Prediction>;
  addListener(
    event: 'onDownloadProgress',
    listener: (event: { progress: number }) => void
  ): { remove(): void };
};

export type DownloadProblem = 'offline' | 'wifi-required' | 'no-space' | 'corrupt' | 'failed';

export type PhoneticsState = {
  /** `unsupported`: this build has no native module (Expo Go, iOS, web). */
  model: 'unsupported' | 'unknown' | 'missing' | 'downloading' | 'ready';
  /** 0 to 1 while downloading. */
  progress: number;
  problem: DownloadProblem | null;
};

export type PhoneticsErrorCode =
  | 'unsupported'
  | 'model-missing'
  | 'no-hebrew'
  | 'too-long'
  | 'cancelled'
  | 'failed';

export class PhoneticsError extends Error {
  constructor(readonly code: PhoneticsErrorCode) {
    super(`Phonetics error: ${code}`);
  }
}

export type GenerateOptions = {
  /** A sentence that may contain the text. It decides between words with the same spelling. */
  context?: string;
  signal?: AbortSignal;
};

/** Generated forms of Hebrew text. The text itself is never changed. */
export type HebrewLanguageService = {
  addNiqqud(hebrewText: string, options?: GenerateOptions): Promise<string>;
  /** In Latin letters; see docs/phonetics.md for the spelling. */
  phoneticTransliteration(hebrewText: string, options?: GenerateOptions): Promise<string>;
  /** Both forms, for every word with its position in the text and its IPA. */
  analyze(hebrewText: string, options?: GenerateOptions): Promise<Analysis>;
};

export type PhoneticsService = ReturnType<typeof createPhoneticsService>;

const errorCode = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;

export function createPhoneticsService(
  native: NativePhonetics | null,
  getConnection: () => 'none' | 'wifi' | 'other'
) {
  let state: PhoneticsState = {
    model: native ? 'unknown' : 'unsupported',
    progress: 0,
    problem: null,
  };
  const listeners = new Set<() => void>();
  // Both forms of a word come from one run of the model, and are usually asked for in a row.
  let last: { key: string; analysis: Analysis } | null = null;

  function update(next: Partial<PhoneticsState>) {
    state = { ...state, ...next };
    listeners.forEach((listener) => listener());
  }

  const currentModel = (): PhoneticsState['model'] => state.model;

  async function refresh() {
    if (!native || currentModel() === 'downloading') return;
    let downloaded = false;
    try {
      downloaded = await native.isModelDownloaded(MODEL.sha256);
    } catch (error) {
      console.warn('Could not read the phonetics model status', error);
    }
    // A download may have started in the meantime.
    if (currentModel() === 'downloading') return;
    update({ model: downloaded ? 'ready' : 'missing', ...(downloaded && { problem: null }) });
  }

  async function predict(ids: number[]): Promise<Prediction> {
    if (!native) throw new PhoneticsError('unsupported');
    if (currentModel() !== 'ready') await refresh();
    if (currentModel() !== 'ready') throw new PhoneticsError('model-missing');
    try {
      return await native.analyze(MODEL.sha256, ids);
    } catch (error) {
      console.warn('Could not run the phonetics model', error);
      await refresh();
      throw new PhoneticsError(currentModel() === 'ready' ? 'failed' : 'model-missing');
    }
  }

  async function analyzeText(
    hebrewText: string,
    { context = '', signal }: GenerateOptions = {}
  ): Promise<Analysis> {
    if (!/[\u05D0-\u05EA]/.test(hebrewText)) throw new PhoneticsError('no-hebrew');
    const place = findInContext(hebrewText, context);
    const inContext = place !== null && prepareText(context).ids.length <= MAX_TOKENS;
    const source = inContext ? context : hebrewText;
    const prepared = prepareText(source);
    if (prepared.ids.length > MAX_TOKENS) throw new PhoneticsError('too-long');

    const key = JSON.stringify([hebrewText, source]);
    if (last?.key === key && currentModel() === 'ready') return last.analysis;

    const prediction = await predict(prepared.ids);
    if (signal?.aborted) throw new PhoneticsError('cancelled');
    // The words around the text have had their influence; the result is about the text only.
    const analysis = inContext
      ? analyze(hebrewText, prepareText(hebrewText), cut(prepared, prediction, place))
      : analyze(source, prepared, prediction);
    last = { key, analysis };
    return analysis;
  }

  return {
    getState: () => state,

    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    refresh,

    /** Does nothing when the model is ready or already being downloaded. */
    async download({ wifiOnly }: { wifiOnly: boolean }) {
      if (!native || state.model === 'downloading' || state.model === 'ready') return;
      const connection = getConnection();
      if (connection === 'none') return update({ model: 'missing', problem: 'offline' });
      if (wifiOnly && connection !== 'wifi') {
        return update({ model: 'missing', problem: 'wifi-required' });
      }

      update({ model: 'downloading', progress: 0, problem: null });
      const subscription = native.addListener('onDownloadProgress', ({ progress }) =>
        update({ progress })
      );
      try {
        const done = await native.downloadModel(MODEL.url, MODEL.sha256, MODEL.bytes);
        update({ model: done ? 'ready' : 'missing' });
      } catch (error) {
        console.warn('Could not download the phonetics model', error);
        const code = errorCode(error);
        const problem: DownloadProblem =
          code === 'ERR_NO_SPACE'
            ? 'no-space'
            : code === 'ERR_MODEL_CORRUPT'
              ? 'corrupt'
              : code === 'ERR_OFFLINE' || getConnection() === 'none'
                ? 'offline'
                : 'failed';
        update({ model: 'missing', problem });
      } finally {
        subscription.remove();
      }
    },

    /** Keeps what was downloaded so far, so that the next download continues there. */
    cancelDownload() {
      if (state.model === 'downloading') native?.cancelDownload();
    },

    async deleteModel() {
      if (!native || state.model === 'downloading') return;
      try {
        await native.deleteModel();
      } catch (error) {
        console.warn('Could not delete the phonetics model', error);
      }
      last = null;
      await refresh();
    },

    /** The model's raw output, for comparing this device with the reference. */
    predict,

    analyze: analyzeText,

    async addNiqqud(hebrewText: string, options?: GenerateOptions) {
      return (await analyzeText(hebrewText, options)).niqqud;
    },

    async phoneticTransliteration(hebrewText: string, options?: GenerateOptions) {
      return (await analyzeText(hebrewText, options)).phonetic;
    },
  } satisfies HebrewLanguageService & Record<string, unknown>;
}

/** The prediction for a part of the text, numbered as if that part had been analyzed alone. */
function cut(
  { units, tokens }: ReturnType<typeof prepareText>,
  prediction: Prediction,
  place: { start: number; end: number }
): Prediction {
  const first = tokens[units.findIndex((unit) => unit.start >= place.start)];
  const pick = (values: number[]) => [0, ...values.slice(first)];
  return {
    niqqud: pick(prediction.niqqud),
    shin: pick(prediction.shin),
    marks: pick(prediction.marks),
  };
}
