import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const dictionary = sqliteTable('dictionary', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** UTC epoch milliseconds. */
  createdAt: integer('created_at').notNull(),
});

export const vocabulary = sqliteTable(
  'vocabulary',
  {
    id: text('id').primaryKey(),
    dictionaryId: text('dictionary_id')
      .notNull()
      .references(() => dictionary.id),
    /** Original spelling, as entered. The normalized columns are only for matching. */
    hebrew: text('hebrew').notNull(),
    english: text('english').notNull(),
    hebrewNormalized: text('hebrew_normalized').notNull(),
    englishNormalized: text('english_normalized').notNull(),
    exampleHebrew: text('example_hebrew'),
    exampleEnglish: text('example_english'),
    /** Who wrote the Hebrew example. Editing a generated one makes it the user's own. */
    exampleOrigin: text('example_origin', { enum: ['generated', 'manual'] }),
    exampleVersion: text('example_version'),
    /**
     * Optional niqqud and Latin pronunciation. `source` is the Hebrew text they belong to, so that
     * a form of an earlier spelling is recognized. See features/vocabulary/word-forms.ts.
     */
    niqqud: text('niqqud'),
    niqqudOrigin: text('niqqud_origin', { enum: ['generated', 'manual'] }),
    niqqudSource: text('niqqud_source'),
    niqqudVersion: text('niqqud_version'),
    phonetic: text('phonetic'),
    phoneticOrigin: text('phonetic_origin', { enum: ['generated', 'manual'] }),
    phoneticSource: text('phonetic_source'),
    phoneticVersion: text('phonetic_version'),
    /** UTC epoch milliseconds. */
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('vocabulary_dictionary_id_idx').on(table.dictionaryId),
    index('vocabulary_hebrew_normalized_idx').on(table.dictionaryId, table.hebrewNormalized),
    index('vocabulary_english_normalized_idx').on(table.dictionaryId, table.englishNormalized),
  ]
);

/**
 * Other answers that the user accepted for a word while training: Hebrew spellings, or English
 * translations. They belong to one text of the word, so they stop counting when it is changed.
 */
export const acceptedSpelling = sqliteTable(
  'accepted_spelling',
  {
    vocabularyId: text('vocabulary_id')
      .notNull()
      .references(() => vocabulary.id, { onDelete: 'cascade' }),
    /** Keys made by normalizeSpelling(): of the word's own text, and of the accepted answer. */
    targetKey: text('target_key').notNull(),
    spellingKey: text('spelling_key').notNull(),
    /** As typed. */
    spelling: text('spelling').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.vocabularyId, table.targetKey, table.spellingKey] })]
);

/**
 * Generated speech that is ready to play. The key covers everything that determines the sound, so
 * a changed text or voice simply has no asset yet; see features/speech/assets.ts.
 */
export const audioAsset = sqliteTable('audio_asset', {
  key: text('key').primaryKey(),
  text: text('text').notNull(),
  voice: text('voice').notNull(),
  fileName: text('file_name').notNull(),
  createdAt: integer('created_at').notNull(),
});

/** Speech the user asked for that is not ready. `pending` is tried again when online. */
export const audioRequest = sqliteTable('audio_request', {
  key: text('key').primaryKey(),
  text: text('text').notNull(),
  voice: text('voice').notNull(),
  status: text('status', { enum: ['pending', 'failed'] }).notNull(),
  problem: text('problem').notNull(),
  createdAt: integer('created_at').notNull(),
});

/** What was sent to the speech service, by local month such as `2026-12`. */
export const speechUsage = sqliteTable('speech_usage', {
  month: text('month').primaryKey(),
  requests: integer('requests').notNull(),
  characters: integer('characters').notNull(),
});

/** Small app-wide values that must stay consistent with the data, such as the active dictionary. */
export const setting = sqliteTable('setting', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

/**
 * Progress of one word in one training mode. A word without a row has not been reviewed in that
 * mode: it is at stage 0 and due. All training rows are deleted together with their word.
 */
export const reviewState = sqliteTable(
  'review_state',
  {
    vocabularyId: text('vocabulary_id')
      .notNull()
      .references(() => vocabulary.id, { onDelete: 'cascade' }),
    mode: text('mode').notNull(),
    /** 0 to 9; the position in the interval ladder. */
    stage: integer('stage').notNull(),
    nextReviewAt: integer('next_review_at').notNull(),
    lastReviewedAt: integer('last_reviewed_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.vocabularyId, table.mode] }),
    index('review_state_due_idx').on(table.mode, table.nextReviewAt),
  ]
);

export const trainingSession = sqliteTable('training_session', {
  id: text('id').primaryKey(),
  mode: text('mode').notNull(),
  /** `ended`: stopped by the user before all items were done. At most one session is `active`. */
  status: text('status', { enum: ['active', 'finished', 'ended'] }).notNull(),
  startedAt: integer('started_at').notNull(),
  finishedAt: integer('finished_at'),
  /** Training time without long breaks, up to `lastActivityAt`. */
  activeMs: integer('active_ms').notNull(),
  lastActivityAt: integer('last_activity_at').notNull(),
  /** The chosen dictionaries, also the source of wrong answer choices. Null before stage 05. */
  dictionaryIds: text('dictionary_ids', { mode: 'json' }).$type<string[]>(),
});

export const sessionItem = sqliteTable(
  'session_item',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => trainingSession.id, { onDelete: 'cascade' }),
    vocabularyId: text('vocabulary_id')
      .notNull()
      .references(() => vocabulary.id, { onDelete: 'cascade' }),
    mode: text('mode').notNull(),
    /** Queue order. Fractions let an item move between two others without renumbering. */
    position: real('position').notNull(),
    status: text('status', { enum: ['pending', 'completed', 'skipped'] }).notNull(),
    /**
     * Set by the first attempt. Only changed when the user corrects its grading, which the attempt
     * records in `correctedAt`.
     */
    firstOutcome: text('first_outcome', { enum: ['correct', 'incorrect'] }),
    attempts: integer('attempts').notNull(),
    /**
     * Vocabulary ids of the answer choices on screen, in order, so that leaving and coming back
     * shows the same ones. Null until the next attempt is shown, and in modes without choices.
     */
    choiceIds: text('choice_ids', { mode: 'json' }).$type<string[]>(),
    /**
     * The question and the answer as they were when the session started, so that editing the word
     * does not change a running session. `prompt` is the pronunciation shown, or the key of the
     * audio played; `target` is the text to type. Null in modes that do not use them.
     */
    prompt: text('prompt'),
    target: text('target'),
  },
  (table) => [
    uniqueIndex('session_item_unique_idx').on(table.sessionId, table.vocabularyId, table.mode),
    index('session_item_vocabulary_idx').on(table.vocabularyId),
  ]
);

/** Every answer given in a session. Only `correctedAt` is ever changed, and only once. */
export const attempt = sqliteTable(
  'attempt',
  {
    id: text('id').primaryKey(),
    sessionItemId: text('session_item_id')
      .notNull()
      .references(() => sessionItem.id, { onDelete: 'cascade' }),
    /** Starts at 1. */
    number: integer('number').notNull(),
    outcome: text('outcome', { enum: ['correct', 'incorrect'] }).notNull(),
    /** What was typed, in modes where the answer is typed. */
    answer: text('answer'),
    /** When the user decided that this incorrect answer was right. `outcome` keeps the original. */
    correctedAt: integer('corrected_at'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [uniqueIndex('attempt_unique_idx').on(table.sessionItemId, table.number)]
);

/** The result of a completed or skipped session item. Rows are only ever inserted. */
export const reviewEvent = sqliteTable(
  'review_event',
  {
    id: text('id').primaryKey(),
    vocabularyId: text('vocabulary_id')
      .notNull()
      .references(() => vocabulary.id, { onDelete: 'cascade' }),
    mode: text('mode').notNull(),
    sessionId: text('session_id')
      .notNull()
      .references(() => trainingSession.id, { onDelete: 'cascade' }),
    /** `practice`: the word was not due, so its schedule did not change. */
    kind: text('kind', { enum: ['scheduled', 'practice'] }).notNull(),
    result: text('result', { enum: ['first-correct', 'retry-correct', 'skipped'] }).notNull(),
    oldStage: integer('old_stage').notNull(),
    newStage: integer('new_stage').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [index('review_event_vocabulary_idx').on(table.vocabularyId, table.mode)]
);

export type ReviewState = typeof reviewState.$inferSelect;
export type TrainingSession = typeof trainingSession.$inferSelect;
export type SessionItem = typeof sessionItem.$inferSelect;
export type Dictionary = typeof dictionary.$inferSelect;
export type VocabularyEntry = typeof vocabulary.$inferSelect;
