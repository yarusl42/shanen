import type { Media } from '@/db/schema';

import { formatTime } from './segments';

export function formatSize(bytes: number): string {
  if (bytes >= 1_000_000_000) return `${(bytes / 1_000_000_000).toFixed(1)} GB`;
  if (bytes >= 1_000_000) return `${Math.round(bytes / 1_000_000)} MB`;
  return `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

export const LANGUAGE_NAMES: Record<Media['language'], string> = { he: 'Hebrew', en: 'English' };

/** `partial` is only left from earlier versions of the app, which wrote texts bit by bit. */
export function describeStatus({ status, transcribedMs, durationMs }: Media): string {
  if (status === 'done') return 'Text ready';
  if (status === 'none') return 'No text yet';
  return `Text up to ${formatTime(transcribedMs)} of ${formatTime(durationMs)}`;
}
