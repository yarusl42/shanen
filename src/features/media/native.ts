import { requireOptionalNativeModule } from 'expo';

import type { NativeModelFiles } from '@/features/examples/service';

import type { SpeechEngine } from './service';

export type MediaInfo = { durationMs: number; hasAudio: boolean; hasVideo: boolean };

/** Replaced by a fake in tests. */
export type NativeMedia = {
  probe(path: string): Promise<MediaInfo>;
  /** Writes 16 kHz mono samples of 16 bits. Resolves to the length, or null when cancelled. */
  decode(path: string, target: string): Promise<number | null>;
  cancelDecoding(): void;
  addListener(event: 'onDecodeProgress', listener: (event: { progress: number }) => void): {
    remove(): void;
  };
};

/** From modules/media-audio and modules/example-model. Null where they are not compiled in. */
export const nativeMedia = requireOptionalNativeModule<NativeMedia>('MediaAudio');
export const nativeSpeechModel = requireOptionalNativeModule<NativeModelFiles>('SpeechModel');

type Times = { t0: number; t1: number };

/** The parts of whisper.rn that are used. */
type Whisper = {
  initWhisper(options: { filePath: string; useGpu: boolean }): Promise<{
    transcribeData(
      data: ArrayBuffer,
      options: { language: string; maxThreads: number; maxContext: number; onProgress: (percent: number) => void }
    ): {
      stop(): Promise<void>;
      promise: Promise<{ language: string; segments: (Times & { text: string })[] }>;
    };
    release(): Promise<void>;
  }>;
  initWhisperVad(options: { filePath: string; isBundleAsset: boolean; useGpu: boolean }): Promise<{
    detectSpeechData(
      data: ArrayBuffer,
      options: { minSpeechDurationMs: number; minSilenceDurationMs: number; speechPadMs: number }
    ): Promise<Times[]>;
    release(): Promise<void>;
  }>;
};

/**
 * Loaded late, since Expo Go does not have its native part. The package has no entry under its own
 * name, and an import would make the type checker read its source, which does not pass our checks.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const getWhisper = () => require('whisper.rn/index') as Whisper;

/** Finds speech. Small enough to be a part of the app; see modules/media-audio. */
const SPEECH_DETECTOR = 'ggml-silero-v6.2.0.bin';
const THREADS = 4;
/** Times are in hundredths of a second. */
const UNIT = 10;

export const engine: SpeechEngine = {
  async loadDetector() {
    const context = await getWhisper().initWhisperVad({ filePath: SPEECH_DETECTOR, isBundleAsset: true, useGpu: false });
    return {
      async detect(samples) {
        const found = await context.detectSpeechData(samples, {
          minSpeechDurationMs: 250,
          minSilenceDurationMs: 200,
          speechPadMs: 0,
        });
        return found.map(({ t0, t1 }) => ({ start: t0 * UNIT, end: t1 * UNIT }));
      },
      release: () => context.release(),
    };
  },

  async loadModel(path) {
    const context = await getWhisper().initWhisper({ filePath: path, useGpu: false });
    return {
      transcribe(samples, language, onProgress) {
        const { promise, stop } = context.transcribeData(samples, {
          language,
          maxThreads: THREADS,
          // What was said before is no hint worth the risk: it makes the model repeat itself.
          maxContext: 0,
          onProgress: (percent) => onProgress?.(Math.min(1, percent / 100)),
        });
        return {
          stop: () => {
            stop().catch(() => {});
          },
          result: promise.then((result) => ({
            language: result.language,
            segments: result.segments.map(({ t0, t1, text }) => ({ start: t0 * UNIT, end: t1 * UNIT, text })),
          })),
        };
      },
      release: () => context.release(),
    };
  },
};
