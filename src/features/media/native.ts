import { requireOptionalNativeModule } from 'expo';

export type MediaInfo = { durationMs: number; hasAudio: boolean; hasVideo: boolean };

type NativeMedia = {
  /** An address is a path, `content://` or `https://`. */
  probe(address: string): Promise<MediaInfo>;
  /** Saves a small JPEG. False when there is no picture. */
  saveThumbnail(address: string, target: string): Promise<boolean>;
  releaseAccess(address: string): void;
};

/** From modules/media-audio. Null where it is not compiled in. */
export const nativeMedia = requireOptionalNativeModule<NativeMedia>('MediaAudio');
