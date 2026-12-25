import { requireOptionalNativeModule } from 'expo';

import type { ArchivedFile } from './manifest';

/** From modules/backup-archive. Null where that is not compiled in. Replaced by a fake in tests. */
export type NativeArchive = {
  /** `manifest` is JSON; its list of files is filled in. Resolves to false when cancelled. */
  write(target: string, manifest: string, files: { name: string; path: string }[]): Promise<boolean>;
  readManifest(source: string): Promise<string>;
  /** Resolves to false when cancelled. */
  extract(source: string, directory: string, files: ArchivedFile[]): Promise<boolean>;
  cancel(): void;
  rename(from: string, to: string): void;
  addListener(event: 'onArchiveProgress', listener: (event: { progress: number }) => void): {
    remove(): void;
  };
};

export const nativeArchive = requireOptionalNativeModule<NativeArchive>('BackupArchive');
