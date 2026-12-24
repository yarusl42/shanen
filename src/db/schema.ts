import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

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

export type Dictionary = typeof dictionary.$inferSelect;
export type VocabularyEntry = typeof vocabulary.$inferSelect;
