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
    /** Set by the first attempt and never changed afterwards. */
    firstOutcome: text('first_outcome', { enum: ['correct', 'incorrect'] }),
    attempts: integer('attempts').notNull(),
    /**
     * Vocabulary ids of the answer choices on screen, in order, so that leaving and coming back
     * shows the same ones. Null until the next attempt is shown, and in modes without choices.
     */
    choiceIds: text('choice_ids', { mode: 'json' }).$type<string[]>(),
  },
  (table) => [
    uniqueIndex('session_item_unique_idx').on(table.sessionId, table.vocabularyId, table.mode),
    index('session_item_vocabulary_idx').on(table.vocabularyId),
  ]
);

/** Every answer given in a session. Rows are only ever inserted. */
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
