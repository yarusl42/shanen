import type { Media } from '@/db/schema';
import { setTranscribing } from '@/lib/heavy-work';

import { MODEL } from './model-file';
import type { SpeechModel } from './model';
import type { NativeMedia } from './native';
import { cleanSegments, findMissed, joinSpeech, planWindows, type Recognized, type Span } from './plan';
import type { Language, MediaRepository } from './repository';

export type SpeechDetector = {
  /** Where someone speaks in these samples, in milliseconds. */
  detect(samples: ArrayBuffer): Promise<Span[]>;
  release(): Promise<void>;
};

export type LoadedSpeechModel = {
  /** Times are relative to the start of the samples. `auto` also finds out the language. */
  transcribe(
    samples: ArrayBuffer,
    language: Language | 'auto',
    /** From 0 to 1. */
    onProgress?: (value: number) => void
  ): { stop(): void; result: Promise<{ language: string; segments: Recognized[] }> };
  release(): Promise<void>;
};

/** Replaced by a fake in tests. */
export type SpeechEngine = {
  loadDetector(): Promise<SpeechDetector>;
  loadModel(path: string): Promise<LoadedSpeechModel>;
};

/** The decoded sound of the file being transcribed. */
export type Sound = {
  path(): string;
  read(startMs: number, endMs: number): ArrayBuffer;
  remove(): void;
};

export type JobProblem =
  | 'model-missing'
  | 'file-missing'
  | 'no-audio'
  | 'unsupported-audio'
  | 'protected'
  | 'no-space'
  | 'other-language'
  | 'failed';

/** The one transcription that is running, or how the last one ended. */
export type Job = {
  mediaId: string;
  step: 'reading' | 'listening' | 'transcribing' | 'stopping' | 'ended';
  /** 0 to 1 within the step. */
  progress: number;
  problem: JobProblem | null;
  /** With `other-language`: what the model heard instead, such as `ru`. */
  heard?: string;
};

/** How much sound the detector gets at once. */
const PIECE = 60_000;
/** Enough to tell a language by, and quick to write down. */
const LANGUAGE_SAMPLE = 15_000;

const PROBLEMS: Record<string, JobProblem> = {
  ERR_NO_AUDIO: 'no-audio',
  ERR_UNSUPPORTED_AUDIO: 'unsupported-audio',
  ERR_MEDIA: 'unsupported-audio',
  ERR_PROTECTED: 'protected',
  ERR_NO_SPACE: 'no-space',
};

class Problem extends Error {
  constructor(
    readonly problem: JobProblem,
    readonly heard?: string
  ) {
    super(problem);
  }
}
class Stopped extends Error {}

export type TranscriptionService = ReturnType<typeof createTranscriptionService>;

export function createTranscriptionService({
  native,
  engine,
  model,
  sound,
  repository,
  getPath,
  exists,
  beforeLoading = async () => {},
}: {
  native: NativeMedia | null;
  engine: SpeechEngine;
  model: Pick<SpeechModel, 'getPaths'>;
  sound: Sound;
  repository: Pick<MediaRepository, 'get' | 'append' | 'finish'>;
  getPath: (id: string) => string;
  exists: (id: string) => boolean;
  /** Frees the memory of other models. */
  beforeLoading?: () => Promise<void>;
}) {
  let job: Job | null = null;
  let controller: AbortController | null = null;
  const listeners = new Set<() => void>();

  function update(next: Partial<Job>) {
    if (job === null) return;
    job = { ...job, ...next };
    listeners.forEach((listener) => listener());
  }

  const isRunning = () => job !== null && job.step !== 'ended';

  async function decode(media: Media, signal: AbortSignal): Promise<number> {
    if (!native) throw new Problem('failed');
    const subscription = native.addListener('onDecodeProgress', ({ progress }) => {
      if (!signal.aborted) update({ progress });
    });
    const cancel = () => native.cancelDecoding();
    signal.addEventListener('abort', cancel);
    try {
      const length = await native.decode(getPath(media.id), sound.path());
      if (length === null || signal.aborted) throw new Stopped();
      return length;
    } finally {
      subscription.remove();
      signal.removeEventListener('abort', cancel);
    }
  }

  async function findSpeech(from: number, length: number, signal: AbortSignal): Promise<Span[]> {
    const detector = await engine.loadDetector();
    try {
      const found: Span[] = [];
      for (let start = from; start < length; start += PIECE) {
        if (signal.aborted) throw new Stopped();
        update({ progress: (start - from) / (length - from) });
        const end = Math.min(length, start + PIECE);
        if (end - start < 100) break;
        for (const span of await detector.detect(sound.read(start, end))) {
          found.push({ start: start + span.start, end: Math.min(end, start + span.end) });
        }
      }
      return joinSpeech(found);
    } finally {
      await detector.release();
    }
  }

  async function listen(
    loaded: LoadedSpeechModel,
    { start, end }: Span,
    language: Language | 'auto',
    signal: AbortSignal,
    onProgress?: (value: number) => void
  ) {
    if (signal.aborted) throw new Stopped();
    const run = loaded.transcribe(sound.read(start, end), language, (value) => {
      if (!signal.aborted) onProgress?.(value);
    });
    signal.addEventListener('abort', run.stop);
    try {
      return await run.result;
    } finally {
      signal.removeEventListener('abort', run.stop);
      // What was heard until then may end in the middle of a word.
      if (signal.aborted) throw new Stopped();
    }
  }

  /**
   * What is spoken, going by a few places. The expected language counts when it is heard in any of
   * them: the model is not always right, and there may be songs or guests.
   */
  async function findLanguage(
    path: string,
    windows: Span[],
    expected: Language,
    signal: AbortSignal
  ): Promise<string> {
    const loaded = await engine.loadModel(path);
    try {
      const places = [...new Set([0, 0.5, 0.9].map((part) => Math.floor(part * windows.length)))];
      const heard: string[] = [];
      for (const place of places) {
        const { start, end } = windows[place];
        const sample = { start, end: Math.min(end, start + LANGUAGE_SAMPLE) };
        const { language } = await listen(loaded, sample, 'auto', signal);
        if (language === expected) return expected;
        heard.push(language);
      }
      const times = (language: string) => heard.filter((other) => other === language).length;
      return heard.reduce((best, language) => (times(language) > times(best) ? language : best));
    } finally {
      await loaded.release();
    }
  }

  async function transcribe(media: Media, anyLanguage: boolean, signal: AbortSignal) {
    if (!exists(media.id)) throw new Problem('file-missing');
    const paths = await model.getPaths();
    if (paths === null) throw new Problem('model-missing');
    const length = await decode(media, signal);
    update({ step: 'listening', progress: 0 });
    const from = media.status === 'partial' ? media.transcribedMs : 0;
    const speech = await findSpeech(from, length, signal);
    const windows = planWindows(speech, length);
    if (windows.length > 0) {
      update({ step: 'transcribing', progress: from / length });
      await beforeLoading();
      if (signal.aborted) throw new Stopped();
      // Forced to a language, a model invents a text in it. So another one listens first.
      if (from === 0 && !anyLanguage) {
        const heard = await findLanguage(paths.language, windows, media.language, signal);
        if (heard !== media.language) throw new Problem('other-language', heard);
      }
      const loaded = await engine.loadModel(paths.speech);
      try {
        for (const window of windows) {
          const heard = await listen(loaded, window, media.language, signal, (value) =>
            update({ progress: (window.start + (window.end - window.start) * value) / length })
          );
          const segments = cleanSegments(heard.segments, window, speech);
          for (const missed of planWindows(findMissed(segments, window, speech), length)) {
            const again = await listen(loaded, missed, media.language, signal);
            segments.push(...cleanSegments(again.segments, missed, speech));
          }
          segments.sort((a, b) => a.start - b.start);
          if (!repository.append(media.id, segments, window.end, MODEL.version)) throw new Stopped();
          update({ progress: window.end / length });
        }
      } finally {
        await loaded.release();
      }
    }
    repository.finish(media.id, length, MODEL.version);
  }

  return {
    getJob: () => job,
    isRunning,

    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /**
     * Makes the transcript of a file, or continues it where it stopped. Every finished part is saved
     * at once. Only one file at a time; does nothing while another is being transcribed. With
     * `anyLanguage` the language is not checked first.
     */
    async start(id: string, { anyLanguage = false }: { anyLanguage?: boolean } = {}) {
      const media = repository.get(id);
      if (isRunning() || !media || media.status === 'done') return;
      const own = new AbortController();
      controller = own;
      job = { mediaId: id, step: 'reading', progress: 0, problem: null };
      update({});
      setTranscribing(true);
      let ending: Partial<Job> = {};
      try {
        await transcribe(media, anyLanguage, own.signal);
      } catch (error) {
        if (error instanceof Problem) ending = { problem: error.problem, heard: error.heard };
        else if (!(error instanceof Stopped) && !own.signal.aborted) {
          console.warn('Could not transcribe', error);
          const code = (error as { code?: string } | null)?.code ?? '';
          ending = { problem: PROBLEMS[code] ?? 'failed' };
        }
      } finally {
        setTranscribing(false);
        try {
          sound.remove();
        } catch (error) {
          console.warn('Could not remove the decoded sound', error); // The next start tries again.
        }
      }
      update({ step: 'ended', ...ending });
    },

    /** Keeps the parts that are finished. */
    stop() {
      if (!isRunning() || controller?.signal.aborted) return;
      update({ step: 'stopping' });
      controller?.abort();
    },
  };
}
