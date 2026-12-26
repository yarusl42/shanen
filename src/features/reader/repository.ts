import { and, asc, count, desc, eq, inArray, sql } from 'drizzle-orm';

import {
  readerAnnotation,
  readerBlock,
  readerDocument,
  readerPage,
  readerState,
  type ReaderDocument,
  type ReaderPage,
  type ReaderState,
} from '@/db/schema';
import type { AppDatabase } from '@/db/types';

import { cleanTitle, type Block, type ImportedDocument } from './model';

export type DocumentSummary = ReaderDocument & {
  /** 0 to 1, or null when it was never opened. */
  progress: number | null;
  /** Pages of a PDF that have no text yet. */
  missingPages: number;
};

/** What the reader needs to know about every block to load the text piece by piece. */
export type BlockOutline = Pick<Block, 'id' | 'section' | 'direction'> & { length: number };

export type ReadingPosition = Pick<ReaderState, 'blockId' | 'section' | 'token' | 'offset' | 'progress'>;

/** A word with niqqud added by the app. */
export type Mark = { blockId: string; token: number; original: string; value: string };

export type ReaderRepository = ReturnType<typeof createReaderRepository>;

/** Rows per statement, so that the number of bound parameters stays below SQLite's limit. */
const BATCH = 50;

function* batches<T>(rows: T[]) {
  for (let start = 0; start < rows.length; start += BATCH) yield rows.slice(start, start + BATCH);
}

const blockColumns = {
  id: readerBlock.id,
  section: readerBlock.section,
  position: readerBlock.position,
  kind: readerBlock.kind,
  level: readerBlock.level,
  marker: readerBlock.marker,
  text: readerBlock.text,
  direction: readerBlock.direction,
  styles: readerBlock.styles,
  asset: readerBlock.asset,
  source: readerBlock.source,
};

export function createReaderRepository(db: AppDatabase, { now = Date.now }: { now?: () => number } = {}) {
  const ofDocument = (documentId: string) => eq(readerBlock.documentId, documentId);

  return {
    /** The documents of one dictionary, last read or added first. */
    list(dictionaryId: string): DocumentSummary[] {
      const missing = new Map(
        db
          .select({ id: readerPage.documentId, pages: count() })
          .from(readerPage)
          .where(eq(readerPage.status, 'missing'))
          .groupBy(readerPage.documentId)
          .all()
          .map(({ id, pages }) => [id, pages])
      );
      return db
        .select({ document: readerDocument, progress: readerState.progress })
        .from(readerDocument)
        .leftJoin(readerState, eq(readerState.documentId, readerDocument.id))
        .where(eq(readerDocument.dictionaryId, dictionaryId))
        .orderBy(
          desc(sql`max(${readerDocument.createdAt}, coalesce(${readerState.updatedAt}, 0))`),
          desc(sql`${readerDocument}.rowid`)
        )
        .all()
        .map(({ document, progress }) => ({
          ...document,
          progress,
          missingPages: missing.get(document.id) ?? 0,
        }));
    },

    get(id: string): ReaderDocument | null {
      const [row] = db.select().from(readerDocument).where(eq(readerDocument.id, id)).all();
      return row ?? null;
    },

    /** The ids of all documents in all dictionaries. */
    allIds(): string[] {
      return db.select({ id: readerDocument.id }).from(readerDocument).all().map(({ id }) => id);
    },

    /** Saves an import completely or not at all. */
    publish(
      id: string,
      dictionaryId: string,
      { format, blocks, warnings, pages, ...document }: ImportedDocument,
      { title, fileName }: { title: string; fileName: string }
    ) {
      db.transaction((tx) => {
        tx.insert(readerDocument)
          .values({
            id,
            dictionaryId,
            title: cleanTitle(title) || document.title,
            format,
            fileName,
            warnings,
            createdAt: now(),
          })
          .run();
        for (const rows of batches(blocks)) {
          tx.insert(readerBlock).values(rows.map((block) => ({ ...block, documentId: id }))).run();
        }
        for (const rows of batches(pages)) {
          tx.insert(readerPage).values(rows.map((page) => ({ ...page, documentId: id, revision: 0 }))).run();
        }
      });
    },

    /** The words saved from it stay in the dictionary. */
    remove(id: string) {
      db.delete(readerDocument).where(eq(readerDocument.id, id)).run();
    },

    outline(documentId: string): BlockOutline[] {
      return db
        .select({
          id: readerBlock.id,
          section: readerBlock.section,
          direction: readerBlock.direction,
          length: sql<number>`length(${readerBlock.text})`,
        })
        .from(readerBlock)
        .where(ofDocument(documentId))
        .orderBy(asc(readerBlock.section), asc(readerBlock.position))
        .all();
    },

    /** In reading order, whatever the order of the ids. */
    blocks(documentId: string, ids: string[]): Block[] {
      const found: Block[] = [];
      for (const part of batches(ids)) {
        found.push(
          ...db
            .select(blockColumns)
            .from(readerBlock)
            .where(and(ofDocument(documentId), inArray(readerBlock.id, part)))
            .all()
        );
      }
      return found.sort((a, b) => a.section - b.section || a.position - b.position);
    },

    getPosition(documentId: string): ReadingPosition | null {
      const [row] = db.select().from(readerState).where(eq(readerState.documentId, documentId)).all();
      return row ?? null;
    },

    savePosition(documentId: string, position: ReadingPosition) {
      const { blockId, section, token, offset, progress } = position;
      const values = { blockId, section, token, offset, progress, updatedAt: now() };
      db.insert(readerState)
        .values({ documentId, ...values })
        .onConflictDoUpdate({ target: readerState.documentId, set: values })
        .run();
    },

    marks(documentId: string, blockIds: string[]): Mark[] {
      const found: Mark[] = [];
      for (const part of batches(blockIds)) {
        found.push(
          ...db
            .select({
              blockId: readerAnnotation.blockId,
              token: readerAnnotation.token,
              original: readerAnnotation.original,
              value: readerAnnotation.value,
            })
            .from(readerAnnotation)
            .where(
              and(
                eq(readerAnnotation.documentId, documentId),
                eq(readerAnnotation.status, 'active'),
                inArray(readerAnnotation.blockId, part)
              )
            )
            .all()
        );
      }
      return found;
    },

    addMarks(documentId: string, marks: Mark[]) {
      const createdAt = now();
      db.transaction((tx) => {
        for (const part of batches(marks)) {
          tx.insert(readerAnnotation)
            .values(part.map((mark) => ({ ...mark, documentId, kind: 'niqqud' as const, status: 'active' as const, createdAt })))
            .onConflictDoUpdate({
              target: [readerAnnotation.documentId, readerAnnotation.blockId, readerAnnotation.token, readerAnnotation.kind],
              set: { original: sql`excluded.original`, value: sql`excluded.value`, status: 'active', createdAt },
            })
            .run();
        }
      });
    },

    removeMarks(documentId: string, places: Pick<Mark, 'blockId' | 'token'>[]) {
      db.transaction((tx) => {
        for (const { blockId, token } of places) {
          tx.delete(readerAnnotation)
            .where(
              and(
                eq(readerAnnotation.documentId, documentId),
                eq(readerAnnotation.blockId, blockId),
                eq(readerAnnotation.token, token)
              )
            )
            .run();
        }
      });
    },

    pages(documentId: string): ReaderPage[] {
      return db
        .select()
        .from(readerPage)
        .where(eq(readerPage.documentId, documentId))
        .orderBy(asc(readerPage.page))
        .all();
    },

    /** Keeps recognized text until the user decides about it. The document does not change. */
    saveDraft(documentId: string, page: number, draft: { text: string; confidence: number } | null) {
      db.update(readerPage)
        .set({ draft })
        .where(and(eq(readerPage.documentId, documentId), eq(readerPage.page, page)))
        .run();
    },

    /** How many words of the page have niqqud, which replacing its text would detach. */
    countMarks(documentId: string, page: number): number {
      const [row] = db
        .select({ marks: count() })
        .from(readerAnnotation)
        .innerJoin(
          readerBlock,
          and(
            eq(readerBlock.documentId, readerAnnotation.documentId),
            eq(readerBlock.id, readerAnnotation.blockId)
          )
        )
        .where(
          and(
            eq(readerAnnotation.documentId, documentId),
            eq(readerAnnotation.status, 'active'),
            eq(readerBlock.section, page)
          )
        )
        .all();
      return row.marks;
    },

    /**
     * Replaces the text of a page. `makeBlocks` gets the new revision, which must be a part of the
     * block ids. Niqqud on the old text is kept as unresolved, since its words may be gone.
     */
    replacePage(
      documentId: string,
      page: number,
      status: ReaderPage['status'],
      makeBlocks: (revision: number) => Block[]
    ) {
      db.transaction((tx) => {
        const ofPage = and(eq(readerPage.documentId, documentId), eq(readerPage.page, page));
        const [row] = tx.select().from(readerPage).where(ofPage).all();
        if (!row) return; // Deleted in the meantime.
        const revision = row.revision + 1;
        const inPage = and(ofDocument(documentId), eq(readerBlock.section, page));
        const old = tx.select({ id: readerBlock.id }).from(readerBlock).where(inPage).all();
        for (const part of batches(old)) {
          tx.update(readerAnnotation)
            .set({ status: 'unresolved' })
            .where(
              and(
                eq(readerAnnotation.documentId, documentId),
                inArray(readerAnnotation.blockId, part.map(({ id }) => id))
              )
            )
            .run();
        }
        tx.delete(readerBlock).where(inPage).run();
        for (const rows of batches(makeBlocks(revision))) {
          tx.insert(readerBlock).values(rows.map((block) => ({ ...block, documentId }))).run();
        }
        tx.update(readerPage).set({ status, revision, draft: null }).where(ofPage).run();
      });
    },
  };
}
