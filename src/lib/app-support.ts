import { requireOptionalNativeModule } from 'expo';

/** From modules/app-support. Null where it is not compiled in. */
export type AppSupport = {
  /** Empty when the app was built without a key. */
  getSpeechKey(): string;
  /** While on, the volume keys send events and leave the volume alone. */
  captureVolumeKeys(on: boolean): void;
  /** False when no app can show it, or the file is gone. */
  openElsewhere(address: string): boolean;
  addListener(event: 'onVolumeKey', listener: (event: { up: boolean }) => void): { remove(): void };
};

export const appSupport = requireOptionalNativeModule<AppSupport>('AppSupport');
