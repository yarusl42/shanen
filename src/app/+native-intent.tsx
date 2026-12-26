import { toFileParam } from '@/features/open/detect';

/** A file opened from another app comes as a `content://` address, which is no route of this app. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  return path.startsWith('content:') ? `/open?uri=${toFileParam(path)}` : path;
}
