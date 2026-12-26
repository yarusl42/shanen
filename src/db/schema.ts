import {
  foreignKey,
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

/** A text imported for reading. Its original file is in the reader folder, named after the id. */
export const readerDocument = sqliteTable(
  'reader_document',
  {
    id: text('id').primaryKey(),
    dictionaryId: text('dictionary_id')
      .notNull()
      .references(() => dictionary.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    format: text('format', { enum: ['txt', 'md', 'epub', 'pdf'] }).notNull(),
    fileName: text('file_name').notNull(),
    /** What the import could not keep, for the user to read. */
    warnings: text('warnings', { mode: 'json' }).$type<string[]>().notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [index('reader_document_dictionary_idx').on(table.dictionaryId)]
);

/**
 * A paragraph, heading or the like. Never changed once saved: recognizing a page again replaces its
 * blocks by new ones with other ids. Words are numbered from the text, see features/reader/tokens.
 */
export const readerBlock = sqliteTable(
  'reader_block',
  {
    documentId: text('document_id')
      .notNull()
      .references(() => readerDocument.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    /** Chapter or page, starting at 1. Together with `position` this is the reading order. */
    section: integer('section').notNull(),
    position: integer('position').notNull(),
    kind: text('kind', {
      enum: ['paragraph', 'heading', 'list-item', 'quote', 'image', 'notice'],
    }).notNull(),
    /** Of a heading, 1 to 6. */
    level: integer('level'),
    /** Of a list item, such as `•` or `2.`. */
    marker: text('marker'),
    text: text('text').notNull(),
    direction: text('direction', { enum: ['rtl', 'ltr'] }).notNull(),
    styles: text('styles', { mode: 'json' })
      .$type<{ start: number; end: number; style: 'bold' | 'italic' }[]>()
      .notNull(),
    /** The file of an image, in the folder of the document. */
    asset: text('asset'),
    /** Where the text comes from, such as `chapter2.xhtml` or `120-480` in a text file. */
    source: text('source'),
  },
  (table) => [
    primaryKey({ columns: [table.documentId, table.id] }),
    index('reader_block_order_idx').on(table.documentId, table.section, table.position),
  ]
);

/** The pages of a PDF. */
export const readerPage = sqliteTable(
  'reader_page',
  {
    documentId: text('document_id')
      .notNull()
      .references(() => readerDocument.id, { onDelete: 'cascade' }),
    /** Starts at 1. */
    page: integer('page').notNull(),
    /**
     * `text`: read from the file. `missing`: has something on it, but no usable text.
     * `recognized`: the user accepted recognized text. `skipped`: the user chose to leave it out.
     */
    status: text('status', {
      enum: ['text', 'blank', 'missing', 'recognized', 'skipped'],
    }).notNull(),
    /** Raised whenever the text is replaced. Part of the ids of the new blocks. */
    revision: integer('revision').notNull(),
    /** Recognized text the user has not accepted yet. */
    draft: text('draft', { mode: 'json' }).$type<{ text: string; confidence: number }>(),
  },
  (table) => [primaryKey({ columns: [table.documentId, table.page] })]
);

/** Where the user stopped reading. */
export const readerState = sqliteTable('reader_state', {
  documentId: text('document_id')
    .primaryKey()
    .references(() => readerDocument.id, { onDelete: 'cascade' }),
  /** The block at the top of the screen; it may have been replaced since. */
  blockId: text('block_id').notNull(),
  section: integer('section').notNull(),
  token: integer('token').notNull(),
  /** Distance from the top of the screen to the word, in pixels. */
  offset: real('offset').notNull(),
  /** 0 to 1. */
  progress: real('progress').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

/** Something the app added to one occurrence of a word. The text itself stays as it is. */
export const readerAnnotation = sqliteTable(
  'reader_annotation',
  {
    documentId: text('document_id')
      .notNull()
      .references(() => readerDocument.id, { onDelete: 'cascade' }),
    blockId: text('block_id').notNull(),
    token: integer('token').notNull(),
    kind: text('kind', { enum: ['niqqud'] }).notNull(),
    /** The word when it was annotated. An annotation is only shown on exactly that word. */
    original: text('original').notNull(),
    value: text('value').notNull(),
    /** `unresolved`: its block was replaced, so it no longer belongs to a word. */
    status: text('status', { enum: ['active', 'unresolved'] }).notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.documentId, table.blockId, table.token, table.kind] })]
);

/**
 * A video or recording to learn from. It stays where it is. Its text is made of subtitles; earlier
 * versions of the app also wrote texts themselves, and copied files into the media folder.
 */
export const media = sqliteTable(
  'media',
  {
    id: text('id').primaryKey(),
    dictionaryId: text('dictionary_id')
      .notNull()
      .references(() => dictionary.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    kind: text('kind', { enum: ['video', 'audio'] }).notNull(),
    /** As it was called where it came from. */
    fileName: text('file_name').notNull(),
    /** 0 when it is not known, as for a link. */
    bytes: integer('bytes').notNull(),
    /** 0 when it is not known. */
    durationMs: integer('duration_ms').notNull(),
    /**
     * Where it was imported from: a file of another app or a link. Its subtitles and thumbnail come
     * from there. Null only for those from before version 0010, which have a copy in the app.
     */
    address: text('address'),
    /** What opens for watching. The user may change it to anything; nothing else depends on it. */
    origin: text('origin'),
    /** The name of a picture in the folder of the video. */
    thumbnail: text('thumbnail'),
    /** What is spoken, as chosen by the user. */
    language: text('language', { enum: ['he', 'en'] }).notNull(),
    /** `partial`: the transcript reaches up to `transcribedMs` and can be continued. */
    status: text('status', { enum: ['none', 'partial', 'done'] }).notNull(),
    transcribedMs: integer('transcribed_ms').notNull(),
    /** What made the transcript. */
    model: text('model'),
    /** Where the user stopped reading: the time of the segment, and the word in it. */
    positionMs: integer('position_ms').notNull(),
    positionToken: integer('position_token').notNull().default(0),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [index('media_dictionary_idx').on(table.dictionaryId)]
);

/** A piece of a transcript with its time in the file. The times never change. */
export const transcriptSegment = sqliteTable(
  'transcript_segment',
  {
    mediaId: text('media_id')
      .notNull()
      .references(() => media.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    startMs: integer('start_ms').notNull(),
    endMs: integer('end_ms').notNull(),
    text: text('text').notNull(),
    /** What was recognized, once the user has corrected `text`. */
    recognized: text('recognized'),
  },
  (table) => [
    primaryKey({ columns: [table.mediaId, table.id] }),
    index('transcript_segment_order_idx').on(table.mediaId, table.startMs),
  ]
);

/** Like reader_annotation: something added to one word of a transcript. */
export const transcriptAnnotation = sqliteTable(
  'transcript_annotation',
  {
    mediaId: text('media_id').notNull(),
    segmentId: text('segment_id').notNull(),
    token: integer('token').notNull(),
    kind: text('kind', { enum: ['niqqud'] }).notNull(),
    original: text('original').notNull(),
    value: text('value').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.mediaId, table.segmentId, table.token, table.kind] }),
    foreignKey({
      columns: [table.mediaId, table.segmentId],
      foreignColumns: [transcriptSegment.mediaId, transcriptSegment.id],
    }).onDelete('cascade'),
  ]
);

/** Where a word was heard. Training does not use it. */
export const vocabularySource = sqliteTable(
  'vocabulary_source',
  {
    vocabularyId: text('vocabulary_id')
      .primaryKey()
      .references(() => vocabulary.id, { onDelete: 'cascade' }),
    mediaId: text('media_id')
      .notNull()
      .references(() => media.id, { onDelete: 'cascade' }),
    startMs: integer('start_ms').notNull(),
    endMs: integer('end_ms').notNull(),
  },
  (table) => [index('vocabulary_source_media_idx').on(table.mediaId)]
);

export type Media = typeof media.$inferSelect;
export type TranscriptSegment = typeof transcriptSegment.$inferSelect;
export type VocabularySource = typeof vocabularySource.$inferSelect;
export type ReaderDocument = typeof readerDocument.$inferSelect;
export type ReaderBlock = typeof readerBlock.$inferSelect;
export type ReaderPage = typeof readerPage.$inferSelect;
export type ReaderState = typeof readerState.$inferSelect;
export type ReviewState = typeof reviewState.$inferSelect;
export type TrainingSession = typeof trainingSession.$inferSelect;
export type SessionItem = typeof sessionItem.$inferSelect;
export type Dictionary = typeof dictionary.$inferSelect;
export type VocabularyEntry = typeof vocabulary.$inferSelect;
