import type { Media } from '@/db/schema';

import { formatTime } from './plan';
import type { Job, JobProblem } from './service';

export function formatSize(bytes: number): string {
  if (bytes >= 1_000_000_000) return `${(bytes / 1_000_000_000).toFixed(1)} GB`;
  if (bytes >= 1_000_000) return `${Math.round(bytes / 1_000_000)} MB`;
  return `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

export const LANGUAGE_NAMES: Record<Media['language'], string> = { he: 'Hebrew', en: 'English' };

export function describeStatus({ status, transcribedMs, durationMs }: Media): string {
  if (status === 'done') return 'Transcript ready';
  if (status === 'none') return 'No transcript yet';
  return `Transcript up to ${formatTime(transcribedMs)} of ${formatTime(durationMs)}`;
}

export function describeJob({ step, progress }: Job): string {
  const percent = `${Math.floor(progress * 100)}%`;
  if (step === 'reading') return `Reading the sound… ${percent}`;
  if (step === 'listening') return `Looking for speech… ${percent}`;
  if (step === 'transcribing') return `Writing the transcript… ${percent}`;
  return step === 'stopping' ? 'Stopping…' : '';
}

export const PROBLEMS: Record<Exclude<JobProblem, 'other-language' | 'model-missing'>, string> = {
  'file-missing': 'The video or recording itself is not on this phone, so it cannot be transcribed.',
  'no-audio': 'This file has no sound.',
  'unsupported-audio': 'This phone cannot read the sound of this file.',
  protected: 'This file is copy-protected, so its sound cannot be read.',
  'no-space': 'There is not enough free storage to read the sound. Free some space and try again.',
  failed: 'The transcript could not be made. What was finished is saved. Try again to continue.',
};

/** The languages people here are likely to hear. Android's JavaScript has no names for languages. */
const NAMES: Partial<Record<string, string>> = {
  am: 'Amharic', ar: 'Arabic', de: 'German', el: 'Greek', en: 'English', es: 'Spanish', fa: 'Persian',
  fr: 'French', he: 'Hebrew', hi: 'Hindi', hu: 'Hungarian', it: 'Italian', ja: 'Japanese', ka: 'Georgian',
  ko: 'Korean', la: 'Latin', nl: 'Dutch', pl: 'Polish', pt: 'Portuguese', ro: 'Romanian', ru: 'Russian',
  th: 'Thai', tr: 'Turkish', uk: 'Ukrainian', yi: 'Yiddish', zh: 'Chinese',
};

/** The English name of a language code such as `ru`. */
export const languageName = (code: string): string => NAMES[code] ?? `another language (${code})`;
