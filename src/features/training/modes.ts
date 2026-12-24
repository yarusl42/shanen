/**
 * Training modes. The id is stored with every review, so it must never change or be reused. Each
 * mode has its own schedule; a new mode starts unreviewed for all existing words.
 */
export const TRAINING_MODES = [
  { id: 'FLASHCARD_HE_EN', label: 'Hebrew → English', exercise: 'flashcard', prompt: 'hebrew' },
  { id: 'FLASHCARD_EN_HE', label: 'English → Hebrew', exercise: 'flashcard', prompt: 'english' },
  {
    id: 'TEXT_RECOGNITION',
    label: 'Hebrew → choose English',
    exercise: 'recognition',
    prompt: 'hebrew',
  },
  {
    id: 'PHONETIC_WRITING',
    label: 'Pronunciation → write Hebrew',
    exercise: 'writing',
    prompt: 'phonetic',
  },
] as const;

export type TrainingMode = (typeof TRAINING_MODES)[number];
export type TrainingModeId = TrainingMode['id'];

export function getMode(id: string): TrainingMode {
  const mode = TRAINING_MODES.find((candidate) => candidate.id === id);
  if (!mode) throw new Error(`Unknown training mode: ${id}`);
  return mode;
}
