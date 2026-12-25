import type { DownloadProblem, NativeModelFiles } from '@/features/examples/service';

import { DOWNLOAD_BYTES, MODELS } from './model-file';

export type ModelState = {
  /** `unsupported`: this build has no native module (Expo Go, iOS, web). */
  model: 'unsupported' | 'unknown' | 'missing' | 'downloading' | 'ready';
  /** 0 to 1 while downloading. */
  progress: number;
  problem: DownloadProblem | null;
};

export type SpeechModel = ReturnType<typeof createSpeechModel>;

const errorCode = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;

/** The download of the speech models, and where they are. */
export function createSpeechModel(
  native: NativeModelFiles | null,
  getConnection: () => 'none' | 'wifi' | 'other'
) {
  let state: ModelState = { model: native ? 'unknown' : 'unsupported', progress: 0, problem: null };
  /** Also between two files, when the native module has nothing to cancel. */
  let cancelled = false;
  const listeners = new Set<() => void>();

  function update(next: Partial<ModelState>) {
    state = { ...state, ...next };
    listeners.forEach((listener) => listener());
  }
  const getModel = (): ModelState['model'] => state.model;

  /** Null unless both are downloaded. */
  async function getPaths(): Promise<{ language: string; speech: string } | null> {
    try {
      const [language, speech] = await Promise.all(
        MODELS.map(({ sha256 }) => native?.getModelPath(sha256) ?? null)
      );
      return language && speech ? { language, speech } : null;
    } catch (error) {
      console.warn('Could not read the speech model status', error);
      return null;
    }
  }

  async function refresh() {
    if (!native || getModel() === 'downloading') return;
    const paths = await getPaths();
    // A download may have started in the meantime.
    if (getModel() === 'downloading') return;
    update({ model: paths ? 'ready' : 'missing', ...(paths && { problem: null }) });
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getPaths,
    refresh,

    /** Does nothing when the model is ready or already being downloaded. */
    async download({ wifiOnly }: { wifiOnly: boolean }) {
      if (!native || state.model === 'downloading' || state.model === 'ready') return;
      const findProblem = (): DownloadProblem | null => {
        const connection = getConnection();
        if (connection === 'none') return 'offline';
        return wifiOnly && connection !== 'wifi' ? 'wifi-required' : null;
      };
      const problem = findProblem();
      if (problem) return update({ model: 'missing', problem });
      cancelled = false;
      update({ model: 'downloading', progress: 0, problem: null });
      let before = 0;
      let current = 0;
      const subscription = native.addListener('onDownloadProgress', ({ progress }) =>
        update({ progress: (before + progress * current) / DOWNLOAD_BYTES })
      );
      try {
        let complete = true;
        for (const { url, sha256, bytes } of MODELS) {
          // The connection may have changed since the last file.
          const changed = findProblem();
          if (changed) return update({ model: 'missing', problem: changed });
          current = bytes;
          complete = await native.downloadModel(url, sha256, bytes);
          if (cancelled) complete = false;
          if (!complete) break;
          before += bytes;
        }
        update({ model: complete ? 'ready' : 'missing' });
      } catch (error) {
        console.warn('Could not download the speech model', error);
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
      if (state.model !== 'downloading') return;
      cancelled = true;
      native?.cancelDownload();
    },

    async remove() {
      if (!native || state.model === 'downloading') return;
      try {
        await native.deleteModel();
      } catch (error) {
        console.warn('Could not delete the speech model', error);
      }
      await refresh();
    },
  };
}
