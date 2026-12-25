import type { RawBlock } from '../model';
import { countLetters, hasHebrew } from '../tokens';

import type { NativePdf, RecognizedPage } from './native';

const SOURCE = 'https://raw.githubusercontent.com/tesseract-ocr/tessdata_best/e12c65a915945e4c28e237a9b52bc4a8f39a0cec';

/** The language files, by Tesseract's names. Both are Apache 2.0. */
export const LANGUAGE_FILES = [
  {
    name: 'heb',
    url: `${SOURCE}/heb.traineddata`,
    sha256: 'dbaa827aea6bc21215638447f17783a1004987c2d0bf5573d111fee397abdae5',
    bytes: 3_704_077,
  },
  {
    name: 'eng',
    url: `${SOURCE}/eng.traineddata`,
    sha256: '8280aed0782fe27257a68ea10fe7ef324ca0f8d85bd2fd145d1c2b560bcb66ba',
    bytes: 15_400_601,
  },
];
const TOTAL_BYTES = LANGUAGE_FILES.reduce((sum, { bytes }) => sum + bytes, 0);
export const DOWNLOAD_SIZE = `${Math.round(TOTAL_BYTES / 1_000_000)} MB`;

/** What is written on the pages. Fewer languages mean fewer mix-ups between their letters. */
export type RecognitionLanguages = 'heb+eng' | 'heb' | 'eng';

/** Below this the text usually needs more than a few corrections. */
export const LOW_CONFIDENCE = 75;

export type DownloadProblem = 'offline' | 'wifi-required' | 'no-space' | 'corrupt' | 'failed';

export type RecognitionState = {
  /** `unsupported`: this build has no native module (Expo Go, iOS, web). */
  model: 'unsupported' | 'unknown' | 'missing' | 'downloading' | 'ready';
  /** 0 to 1 while downloading. */
  progress: number;
  problem: DownloadProblem | null;
};

export type RecognizedText = { text: string; confidence: number };

const errorCode = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;

/**
 * Puts recognized words into paragraphs, separated by blank lines. Nothing is added or corrected;
 * the confidence says how sure Tesseract is of the letters, on average.
 */
export function toText({ words }: RecognizedPage): RecognizedText {
  type Paragraph = { lines: string[][]; score: number; letters: number };
  const paragraphs: Paragraph[] = [];
  for (const { text: raw, confidence, line, paragraph } of words) {
    const text = raw.replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '').trim();
    if (!text) continue;
    if (paragraph || paragraphs.length === 0) paragraphs.push({ lines: [], score: 0, letters: 0 });
    const current = paragraphs[paragraphs.length - 1];
    if (line || current.lines.length === 0) current.lines.push([]);
    current.lines[current.lines.length - 1].push(text);
    current.score += confidence * text.length;
    current.letters += text.length;
  }
  // Specks and pictures come out as a few unlikely signs.
  const kept = paragraphs.filter(({ lines, score, letters }) => {
    const { hebrew, latin } = countLetters(lines.flat().join(''));
    return score / letters >= 30 && (hebrew + latin > 0 || score / letters >= 60);
  });
  const letters = kept.reduce((sum, paragraph) => sum + paragraph.letters, 0);
  const score = kept.reduce((sum, paragraph) => sum + paragraph.score, 0);
  return {
    text: kept
      .map(({ lines }) =>
        lines
          .map((words) => words.join(' '))
          .reduce((text, next) =>
            /[a-z]-$/.test(text) && /^[a-z]/.test(next) ? text.slice(0, -1) + next : `${text} ${next}`
          )
      )
      .join('\n\n'),
    confidence: letters === 0 ? 0 : Math.round(score / letters),
  };
}

/** The blocks of a page from text the user accepted, with blank lines between paragraphs. */
export function textToBlocks(text: string, page: number): RawBlock[] {
  const fallback = hasHebrew(text) ? 'rtl' : 'ltr';
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== '')
    .map((paragraph) => {
      const { hebrew, latin } = countLetters(paragraph);
      return {
        kind: 'paragraph' as const,
        text: paragraph,
        direction: hebrew === latin ? fallback : hebrew > latin ? ('rtl' as const) : ('ltr' as const),
        source: `page ${page}, recognized`,
      };
    });
}

export type RecognitionService = ReturnType<typeof createRecognitionService>;

export function createRecognitionService(
  native: NativePdf | null,
  getConnection: () => 'none' | 'wifi' | 'other'
) {
  let state: RecognitionState = {
    model: native ? 'unknown' : 'unsupported',
    progress: 0,
    problem: null,
  };
  const listeners = new Set<() => void>();

  function update(next: Partial<RecognitionState>) {
    state = { ...state, ...next };
    listeners.forEach((listener) => listener());
  }
  const currentModel = (): RecognitionState['model'] => state.model;

  async function refresh() {
    if (!native || currentModel() === 'downloading') return;
    let ready = false;
    try {
      const found = await Promise.all(LANGUAGE_FILES.map(({ name }) => native.hasLanguage(name)));
      ready = found.every(Boolean);
    } catch (error) {
      console.warn('Could not read the status of the language files', error);
    }
    if (currentModel() === 'downloading') return;
    update({ model: ready ? 'ready' : 'missing', ...(ready && { problem: null }) });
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

    async download({ wifiOnly }: { wifiOnly: boolean }) {
      if (!native || state.model === 'downloading' || state.model === 'ready') return;
      const connection = getConnection();
      if (connection === 'none') return update({ model: 'missing', problem: 'offline' });
      if (wifiOnly && connection !== 'wifi') {
        return update({ model: 'missing', problem: 'wifi-required' });
      }
      update({ model: 'downloading', progress: 0, problem: null });
      let done = 0;
      const subscription = native.addListener('onDownloadProgress', ({ bytes }) => {
        done += bytes;
        const progress = Math.min(1, done / TOTAL_BYTES);
        if (progress - state.progress >= 0.01) update({ progress });
      });
      try {
        let complete = true;
        for (const { name, url, sha256, bytes } of LANGUAGE_FILES) {
          if (await native.hasLanguage(name)) done += bytes;
          else complete = await native.downloadLanguage(name, url, sha256);
          if (!complete) break;
        }
        update({ model: complete ? 'ready' : 'missing' });
      } catch (error) {
        console.warn('Could not download the language files', error);
        const code = errorCode(error);
        update({
          model: 'missing',
          problem:
            code === 'ERR_NO_SPACE'
              ? 'no-space'
              : code === 'ERR_MODEL_CORRUPT'
                ? 'corrupt'
                : code === 'ERR_OFFLINE' || getConnection() === 'none'
                  ? 'offline'
                  : 'failed',
        });
      } finally {
        subscription.remove();
      }
    },

    cancelDownload() {
      if (state.model === 'downloading') native?.cancelDownload();
    },

    async deleteFiles() {
      if (!native || state.model === 'downloading') return;
      try {
        await native.deleteLanguages();
      } catch (error) {
        console.warn('Could not delete the language files', error);
      }
      await refresh();
    },

    /**
     * Recognizes pages one after another, so only one is in memory. Every result is handed over as
     * soon as it is there. Returns the pages that failed.
     */
    async recognize(
      path: string,
      pages: number[],
      languages: RecognitionLanguages,
      {
        signal,
        onStart,
        onResult,
      }: {
        signal: AbortSignal;
        onStart?: (page: number, index: number) => void;
        onResult: (page: number, result: RecognizedText) => void;
      }
    ): Promise<number[]> {
      if (!native) throw new Error('The PDF module is missing');
      const failed: number[] = [];
      const stop = () => native.stopRecognition();
      signal.addEventListener('abort', stop);
      try {
        for (const [index, page] of pages.entries()) {
          if (signal.aborted) break;
          onStart?.(page, index);
          try {
            const result: RecognizedPage = JSON.parse(
              await native.recognizePage(path, page - 1, languages)
            );
            // A page that was stopped half-way must not look finished.
            if (!signal.aborted) onResult(page, toText(result));
          } catch (error) {
            if (signal.aborted) break;
            console.warn(`Could not recognize page ${page}`, error);
            failed.push(page);
            if (errorCode(error) === 'ERR_MODEL_MISSING') {
              await refresh();
              return pages.slice(index);
            }
          }
        }
      } finally {
        signal.removeEventListener('abort', stop);
        // The recognizer keeps about 100 MB, so it is not left in memory.
        await native.releaseRecognizer().catch(() => {});
        await native.closeDocument().catch(() => {});
      }
      return failed;
    },
  };
}
