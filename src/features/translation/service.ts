import { normalizeText, type Language } from '@/features/vocabulary/text';

export type LanguageCode = 'he' | 'en';

/** The part of the native ML Kit module the service needs. Replaced by a fake in tests. */
export type NativeTranslator = {
  isModelDownloaded(): Promise<boolean>;
  downloadModel(wifiOnly: boolean): Promise<void>;
  translate(text: string, source: LanguageCode, target: LanguageCode): Promise<string>;
  getConnection(): 'none' | 'wifi' | 'other';
};

export type DownloadProblem = 'offline' | 'wifi-required' | 'failed';

export type TranslationState = {
  /**
   * `unsupported`: this build has no native module (Expo Go, iOS, web). `unknown`: not checked yet.
   * ML Kit reports no download percentage, so `downloading` has no progress.
   */
  model: 'unsupported' | 'unknown' | 'missing' | 'downloading' | 'ready';
  problem: DownloadProblem | null;
};

export type TranslationErrorCode = 'unsupported' | 'model-missing' | 'cancelled' | 'failed';

export class TranslationError extends Error {
  constructor(readonly code: TranslationErrorCode) {
    super(`Translation error: ${code}`);
  }
}

export type TranslationService = ReturnType<typeof createTranslationService>;

export const LANGUAGE_CODES: Record<Language, LanguageCode> = { hebrew: 'he', english: 'en' };

/** On-device Hebrew-English translation. Never uses the network except to download the model. */
export function createTranslationService(native: NativeTranslator | null) {
  let state: TranslationState = { model: native ? 'unknown' : 'unsupported', problem: null };
  // Changes with every download and cancellation, so that an abandoned download is ignored.
  let downloadId = 0;
  const listeners = new Set<() => void>();

  function update(next: TranslationState) {
    state = next;
    listeners.forEach((listener) => listener());
  }

  /** Asks the device whether the model is there. A running download keeps its state. */
  async function refresh() {
    if (!native || state.model === 'downloading') return;
    let downloaded = false;
    try {
      downloaded = await native.isModelDownloaded();
    } catch (error) {
      console.warn('Could not read the translation model status', error);
    }
    // The call may have been overtaken by a download that started in the meantime.
    if ((state.model as TranslationState['model']) === 'downloading') return;
    update({ model: downloaded ? 'ready' : 'missing', problem: downloaded ? null : state.problem });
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

      // ML Kit would silently wait for a connection, so report a missing one right away.
      const connection = native.getConnection();
      if (connection === 'none') return update({ model: 'missing', problem: 'offline' });
      if (wifiOnly && connection !== 'wifi') {
        return update({ model: 'missing', problem: 'wifi-required' });
      }

      const id = ++downloadId;
      update({ model: 'downloading', problem: null });
      try {
        await native.downloadModel(wifiOnly);
        if (id === downloadId) update({ model: 'ready', problem: null });
      } catch (error) {
        console.warn('Could not download the translation model', error);
        if (id === downloadId) update({ model: 'missing', problem: 'failed' });
      }
    },

    /** Stops waiting. ML Kit cannot abort a download, so the model may still arrive later. */
    cancelDownload() {
      if (state.model !== 'downloading') return;
      downloadId++;
      update({ model: 'missing', problem: null });
    },

    /** Rejects with a TranslationError. Aborting discards the result. */
    async translate(
      text: string,
      source: LanguageCode,
      target: LanguageCode,
      signal?: AbortSignal
    ): Promise<string> {
      if (!native) throw new TranslationError('unsupported');
      if (state.model !== 'ready') await refresh();
      if (signal?.aborted) throw new TranslationError('cancelled');
      if (state.model !== 'ready') throw new TranslationError('model-missing');

      let result: string;
      try {
        result = (await native.translate(text.trim(), source, target)).trim();
      } catch (error) {
        console.warn('Translation failed', error);
        if (signal?.aborted) throw new TranslationError('cancelled');
        // The system may have removed the model since it was last checked.
        update({ model: 'unknown', problem: null });
        await refresh();
        throw new TranslationError(state.model === 'ready' ? 'failed' : 'model-missing');
      }
      if (signal?.aborted) throw new TranslationError('cancelled');
      if (!normalizeText(result)) throw new TranslationError('failed');
      return result;
    },
  };
}
