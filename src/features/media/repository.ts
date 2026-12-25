import { and, asc, count, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';

import {
  media,
  transcriptAnnotation,
  transcriptSegment,
  vocabularySource,
  type Media,
  type TranscriptSegment,
  type VocabularySource,
} from '@/db/schema';
import type { AppDatabase } from '@/db/types';
import { cleanTitle } from '@/features/reader/model';
import type { Mark } from '@/features/reader/repository';
import { tokenize } from '@/features/reader/tokens';

import type { Recognized } from './plan';

export type MediaRepository = ReturnType<typeof createMediaRepository>;
export type NewMedia = Pick<Media, 'id' | 'dictionaryId' | 'title' | 'kind' | 'fileName' | 'bytes' | 'durationMs' | 'language'>;
/** A part of a recording. */
export type Heard = Pick<VocabularySource, 'mediaId' | 'startMs' | 'endMs'>;
export type Language = Media['language'];

const BATCH = 50;

/**
 * Finds the words of the old text in the new one, so that what belongs to a word moves with it.
 * Returns the new number of every old word, or undefined where the word is gone.
 */
export function matchWords(before: string, after: string): (number | undefined)[] {
  const from = tokenize(before).map(({ text }) => text);
  const to = tokenize(after).map(({ text }) => text);
  // The longest common subsequence.
  const lengths = Array.from({ length: from.length + 1 }, () => new Array<number>(to.length + 1).fill(0));
  for (let i = from.length - 1; i >= 0; i--) {
    for (let j = to.length - 1; j >= 0; j--) {
      lengths[i][j] =
        from[i] === to[j] ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
  }
  const result: (number | undefined)[] = new Array(from.length).fill(undefined);
  for (let i = 0, j = 0; i < from.length && j < to.length; ) {
    if (from[i] === to[j]) result[i++] = j++;
    else if (lengths[i + 1][j] >= lengths[i][j + 1]) i++;
    else j++;
  }
  return result;
}

export function createMediaRepository(db: AppDatabase, { now = Date.now }: { now?: () => number } = {}) {
  const ofMedia = (id: string) => eq(transcriptSegment.mediaId, id);
  const update = (id: string, values: Partial<Media>) =>
    db.update(media).set(values).where(eq(media.id, id)).run();

  return {
    /** Of one dictionary, the newest first. */
    list(dictionaryId: string): Media[] {
      return db
        .select()
        .from(media)
        .where(eq(media.dictionaryId, dictionaryId))
        .orderBy(desc(media.createdAt), desc(sql`rowid`))
        .all();
    },

    get(id: string): Media | null {
      const [row] = db.select().from(media).where(eq(media.id, id)).all();
      return row ?? null;
    },

    allIds: (): string[] => db.select({ id: media.id }).from(media).all().map(({ id }) => id),

    add({ title, ...values }: NewMedia) {
      db.insert(media)
        .values({
          ...values,
          title: cleanTitle(title) || values.fileName,
          status: 'none',
          transcribedMs: 0,
          positionMs: 0,
          createdAt: now(),
        })
        .run();
    },

    /** Words saved from it stay, without the original speech. */
    remove(id: string) {
      db.delete(media).where(eq(media.id, id)).run();
    },

    savePosition: (id: string, positionMs: number) => update(id, { positionMs: Math.round(positionMs) }),

    segments(id: string): TranscriptSegment[] {
      return db
        .select()
        .from(transcriptSegment)
        .where(ofMedia(id))
        .orderBy(asc(transcriptSegment.startMs))
        .all();
    },

    /** Removes the transcript, with corrections and niqqud, to make it again. */
    startOver(id: string, language: Language) {
      db.transaction((tx) => {
        tx.delete(transcriptSegment).where(ofMedia(id)).run();
        tx.update(media)
          .set({ status: 'none', transcribedMs: 0, model: null, language })
          .where(eq(media.id, id))
          .run();
      });
    },

    /** Saves a part of the transcript together with how far it reaches. False when it was deleted. */
    append(id: string, segments: Recognized[], transcribedMs: number, model: string): boolean {
      return db.transaction((tx) => {
        const [row] = tx.select({ id: media.id }).from(media).where(eq(media.id, id)).all();
        if (!row) return false;
        const rows = segments.map(({ start, end, text }) => ({
          mediaId: id,
          id: `t${start}`,
          startMs: start,
          endMs: end,
          text,
        }));
        for (let at = 0; at < rows.length; at += BATCH) {
          tx.insert(transcriptSegment).values(rows.slice(at, at + BATCH)).onConflictDoNothing().run();
        }
        tx.update(media)
          .set({ status: 'partial', transcribedMs: Math.round(transcribedMs), model })
          .where(eq(media.id, id))
          .run();
        return true;
      });
    },

    finish(id: string, durationMs: number, model: string) {
      update(id, { status: 'done', transcribedMs: Math.round(durationMs), model });
    },

    /** What starting over would remove. */
    countChanges(id: string): number {
      const [{ corrected }] = db
        .select({ corrected: count() })
        .from(transcriptSegment)
        .where(and(ofMedia(id), isNotNull(transcriptSegment.recognized)))
        .all();
      const [{ marks }] = db
        .select({ marks: count() })
        .from(transcriptAnnotation)
        .where(eq(transcriptAnnotation.mediaId, id))
        .all();
      return corrected + marks;
    },

    /**
     * Corrects the text of a segment. Its time stays, what was recognized is kept, and niqqud moves
     * along with the words that are still there. An empty text removes the segment.
     */
    correct(id: string, segmentId: string, text: string) {
      const next = text.replace(/\s+/g, ' ').trim();
      const here = and(ofMedia(id), eq(transcriptSegment.id, segmentId));
      const marksHere = and(
        eq(transcriptAnnotation.mediaId, id),
        eq(transcriptAnnotation.segmentId, segmentId)
      );
      db.transaction((tx) => {
        const [segment] = tx.select().from(transcriptSegment).where(here).all();
        if (!segment || segment.text === next) return;
        if (next === '') {
          tx.delete(transcriptSegment).where(here).run();
          return;
        }
        const moved = matchWords(segment.text, next);
        const marks = tx.select().from(transcriptAnnotation).where(marksHere).all();
        tx.delete(transcriptAnnotation).where(marksHere).run();
        const recognized = segment.recognized ?? segment.text;
        tx.update(transcriptSegment)
          .set({ text: next, recognized: recognized === next ? null : recognized })
          .where(here)
          .run();
        for (const mark of marks) {
          const token = moved[mark.token];
          if (token !== undefined) tx.insert(transcriptAnnotation).values({ ...mark, token }).run();
        }
      });
    },

    marks(id: string, segmentIds: string[]): Mark[] {
      const found: Mark[] = [];
      for (let at = 0; at < segmentIds.length; at += BATCH) {
        found.push(
          ...db
            .select({
              blockId: transcriptAnnotation.segmentId,
              token: transcriptAnnotation.token,
              original: transcriptAnnotation.original,
              value: transcriptAnnotation.value,
            })
            .from(transcriptAnnotation)
            .where(
              and(
                eq(transcriptAnnotation.mediaId, id),
                inArray(transcriptAnnotation.segmentId, segmentIds.slice(at, at + BATCH))
              )
            )
            .all()
        );
      }
      return found;
    },

    addMarks(id: string, marks: Mark[]) {
      const createdAt = now();
      db.transaction((tx) => {
        for (const { blockId, ...mark } of marks) {
          tx.insert(transcriptAnnotation)
            .values({ ...mark, mediaId: id, segmentId: blockId, kind: 'niqqud', createdAt })
            .onConflictDoUpdate({
              target: [
                transcriptAnnotation.mediaId,
                transcriptAnnotation.segmentId,
                transcriptAnnotation.token,
                transcriptAnnotation.kind,
              ],
              set: { original: mark.original, value: mark.value, createdAt },
            })
            .run();
        }
      });
    },

    removeMarks(id: string, places: Pick<Mark, 'blockId' | 'token'>[]) {
      db.transaction((tx) => {
        for (const { blockId, token } of places) {
          tx.delete(transcriptAnnotation)
            .where(
              and(
                eq(transcriptAnnotation.mediaId, id),
                eq(transcriptAnnotation.segmentId, blockId),
                eq(transcriptAnnotation.token, token)
              )
            )
            .run();
        }
      });
    },

    /** How many words have their original speech in this file. */
    countWords(id: string): number {
      const [{ words }] = db
        .select({ words: count() })
        .from(vocabularySource)
        .where(eq(vocabularySource.mediaId, id))
        .all();
      return words;
    },

    getSource(vocabularyId: string): Heard | null {
      const { mediaId, startMs, endMs } = vocabularySource;
      const [row] = db
        .select({ mediaId, startMs, endMs })
        .from(vocabularySource)
        .where(eq(vocabularySource.vocabularyId, vocabularyId))
        .all();
      return row ?? null;
    },

    setSource(source: VocabularySource) {
      const { vocabularyId, ...values } = source;
      db.insert(vocabularySource)
        .values(source)
        .onConflictDoUpdate({ target: vocabularySource.vocabularyId, set: values })
        .run();
    },

    removeSource(vocabularyId: string) {
      db.delete(vocabularySource).where(eq(vocabularySource.vocabularyId, vocabularyId)).run();
    },
  };
}
