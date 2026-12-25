import { isTranscribing } from '@/lib/heavy-work';

import {
  buildPrompt,
  MAX_WORD_LENGTH,
  parseSentence,
  repeatsContext,
  usesWord,
  type ExampleRequest,
} from './prompt';

/** A Q4_K_M conversion of dicta-il/DictaLM-3.0-1.7B-Instruct (Apache 2.0), at a fixed revision. */
export const MODEL = {
  url: 'https://huggingface.co/EMD123/DictaLM-3.0-1.7B-Instruct-Q4_K_M-GGUF/resolve/2f41ecf9bdeb2d75ff4dd85266970402c59c14d8/dictalm-3.0-1.7b-instruct-q4_k_m.gguf',
  sha256: '68998faec0aee53a93ba116dd0a89e9857092a3e693578aff52502148a3d6707',
  bytes: 1_107_404_704,
};

/** Saved with generated examples. Raise the last number when the prompt changes. */
export const GENERATOR_VERSION = 'dictalm-3.0-1.7b-instruct-q4_k_m/1';

const MAX_ATTEMPTS = 3;
const MAX_TOKENS = 120;
/** The loaded model takes about 1.6 GB, so it is released soon after the last use. */
export const IDLE_MS = 60_000;

/** The part of the native module the service needs. Replaced by a fake in tests. */
export type NativeModelFiles = {
  /** Null when the model is not downloaded. */
  getModelPath(sha256: string): Promise<string | null>;
  /** Continues an interrupted download. Resolves to false when cancelled. */
  downloadModel(url: string, sha256: string, bytes: number): Promise<boolean>;
  cancelDownload(): void;
  deleteModel(): Promise<void>;
  addListener(
    event: 'onDownloadProgress',
    listener: (event: { progress: number }) => void
  ): { remove(): void };
};

export type Completion = {
  prompt: string;
  grammar: string;
  maxTokens: number;
  temperature: number;
  seed: number;
};

/** A model in memory. */
export type LoadedModel = {
  complete(completion: Completion): Promise<string>;
  /** Makes a running completion return early. */
  stop(): void;
  release(): Promise<void>;
};

export type LoadModel = (path: string) => Promise<LoadedModel>;

export type DownloadProblem = 'offline' | 'wifi-required' | 'no-space' | 'corrupt' | 'failed';

export type ExampleState = {
  /** `unsupported`: this build has no native module (Expo Go, iOS, web). */
  model: 'unsupported' | 'unknown' | 'missing' | 'downloading' | 'ready';
  /** 0 to 1 while downloading. */
  progress: number;
  problem: DownloadProblem | null;
};

export type ExampleErrorCode =
  | 'unsupported'
  | 'model-missing'
  | 'no-hebrew'
  | 'too-long'
  /** The model answered, but never with one usable sentence. */
  | 'no-sentence'
  | 'cancelled'
  /** A transcript is being made, which needs the memory. */
  | 'busy'
  | 'failed';

export class ExampleError extends Error {
  constructor(readonly code: ExampleErrorCode) {
    super(`Example error: ${code}`);
  }
}

export type Example = {
  sentence: string;
  /** False when neither the word nor a form of it was recognized in the sentence. */
  usesWord: boolean;
  /** How long it took, and how much of that was loading the model. */
  ms: number;
  loadMs: number;
};

/** Writes Hebrew example sentences. Also meant for text that is not in the vocabulary yet. */
export type ExampleService = ReturnType<typeof createExampleService>;

const errorCode = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;

export function createExampleService(
  native: NativeModelFiles | null,
  loadModel: LoadModel,
  getConnection: () => 'none' | 'wifi' | 'other'
) {
  let state: ExampleState = {
    model: native ? 'unknown' : 'unsupported',
    progress: 0,
    problem: null,
  };
  const listeners = new Set<() => void>();
  let loaded: LoadedModel | null = null;
  let idle: ReturnType<typeof setTimeout> | undefined;
  /** Everything that uses the loaded model waits for what came before it. */
  let queue: Promise<unknown> = Promise.resolve();

  function update(next: Partial<ExampleState>) {
    state = { ...state, ...next };
    listeners.forEach((listener) => listener());
  }

  const currentModel = (): ExampleState['model'] => state.model;

  function enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result = queue.then(work);
    queue = result.catch(() => {});
    return result;
  }

  async function findModel(): Promise<string | null> {
    if (!native) return null;
    try {
      return await native.getModelPath(MODEL.sha256);
    } catch (error) {
      console.warn('Could not read the example model status', error);
      return null;
    }
  }

  async function refresh() {
    if (!native || currentModel() === 'downloading') return;
    const path = await findModel();
    // A download may have started in the meantime.
    if (currentModel() === 'downloading') return;
    update({ model: path ? 'ready' : 'missing', ...(path && { problem: null }) });
  }

  async function unload() {
    clearTimeout(idle);
    const model = loaded;
    loaded = null;
    try {
      await model?.release();
    } catch (error) {
      console.warn('Could not release the example model', error);
    }
  }

  async function load(): Promise<LoadedModel> {
    if (loaded) return loaded;
    if (isTranscribing()) throw new ExampleError('busy');
    const path = await findModel();
    if (path === null) {
      await refresh();
      throw new ExampleError('model-missing');
    }
    loaded = await loadModel(path);
    return loaded;
  }

  async function write(request: ExampleRequest, signal?: AbortSignal): Promise<Example> {
    const throwIfCancelled = () => {
      if (signal?.aborted) throw new ExampleError('cancelled');
    };
    throwIfCancelled();
    clearTimeout(idle);
    const start = Date.now();
    let stop = () => {};
    try {
      const model = await load();
      const loadMs = Date.now() - start;
      throwIfCancelled();
      stop = () => model.stop();
      signal?.addEventListener('abort', stop);

      let prompt = buildPrompt(request);
      let fallback: string | null = null;
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const output = await model.complete({
          prompt: prompt.prompt,
          grammar: prompt.grammar,
          maxTokens: MAX_TOKENS,
          // Steady at first; a new attempt has to come up with something else.
          temperature: 0.3 + attempt * 0.2,
          seed: Math.floor(Math.random() * 2 ** 31),
        });
        throwIfCancelled();
        const sentence = parseSentence(output, prompt);
        if (sentence === null) continue;
        if (repeatsContext(sentence, request.context)) {
          // It clings to the text. The meaning alone has to do then, if there is one.
          if (request.english.trim()) prompt = buildPrompt({ ...request, context: undefined });
          continue;
        }
        if (usesWord(sentence, request.hebrew)) {
          return { sentence, usesWord: true, ms: Date.now() - start, loadMs };
        }
        fallback ??= sentence;
      }
      if (fallback === null) throw new ExampleError('no-sentence');
      return { sentence: fallback, usesWord: false, ms: Date.now() - start, loadMs };
    } catch (error) {
      if (error instanceof ExampleError) throw error;
      throwIfCancelled();
      console.warn('Could not run the example model', error);
      await unload(); // It may be in a bad state.
      throw new ExampleError('failed');
    } finally {
      signal?.removeEventListener('abort', stop);
      clearTimeout(idle);
      idle = setTimeout(() => enqueue(unload), IDLE_MS);
    }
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
        console.warn('Could not download the example model', error);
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
      await enqueue(async () => {
        await unload();
        try {
          await native.deleteModel();
        } catch (error) {
          console.warn('Could not delete the example model', error);
        }
      });
      await refresh();
    },

    /** Frees the memory, after what is still running. The next sentence loads the model again. */
    release: () => enqueue(unload),

    /**
     * One Hebrew sentence that uses the text in the given meaning. Rejects with an ExampleError.
     * Requests run one at a time.
     */
    async generate(
      sourceHebrew: string,
      englishMeaning: string,
      { context, signal }: { context?: string; signal?: AbortSignal } = {}
    ): Promise<Example> {
      if (!native) throw new ExampleError('unsupported');
      if (!/[\u05D0-\u05EA]/.test(sourceHebrew)) throw new ExampleError('no-hebrew');
      if (sourceHebrew.trim().length > MAX_WORD_LENGTH) throw new ExampleError('too-long');
      return enqueue(() =>
        write({ hebrew: sourceHebrew, english: englishMeaning, context }, signal)
      );
    },
  };
}
