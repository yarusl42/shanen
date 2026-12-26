import type { Media } from '@/db/schema';

/** Where the text of a video comes from. Only what a person wrote can be expected to be right. */
export type TextSource = 'imported' | 'youtube-generated' | 'generated';

export const SOURCE_LABELS: Record<TextSource, string> = {
  imported: 'Imported',
  'youtube-generated': 'YouTube generated',
  /** By earlier versions of the app. */
  generated: 'Generated',
};

const YOUTUBE = 'youtube:';
const AUTOMATIC = ':automatic';
const FILE = 'file';
const UNTIMED = 'file:untimed';

/** Saved as what made a text. */
export const youTubeModel = (language: string, automatic: boolean) =>
  `${YOUTUBE}${language}${automatic ? AUTOMATIC : ''}`;
export const fileModel = (timed: boolean) => (timed ? FILE : UNTIMED);

/** Null while there is no text. */
export function getTextSource({ status, model }: Pick<Media, 'status' | 'model'>): TextSource | null {
  if (status === 'none' || model === null) return null;
  if (model.startsWith(YOUTUBE)) return model.endsWith(AUTOMATIC) ? 'youtube-generated' : 'imported';
  return model === FILE || model === UNTIMED ? 'imported' : 'generated';
}

/** A plain text does not say when anything is said. */
export const hasTimes = ({ model }: Pick<Media, 'model'>) => model !== UNTIMED;
