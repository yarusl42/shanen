import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { Media, TranscriptSegment } from '@/db/schema';
import type { InteractiveTextHandle, TextSource } from '@/features/reader/interactive-text';
import { directionOf, type Block } from '@/features/reader/model';
import { MenuButton, ReaderFrame } from '@/features/reader/reader-frame';
import { surroundingSentence } from '@/features/reader/render';

import { useMedia } from './media-provider';
import type { MediaRepository } from './repository';

/** Neighbours shown to the translator and the example writer along with a short segment. */
const MAX_CONTEXT = 300;

const toBlock = ({ id, text }: TranscriptSegment, position: number): Block => ({
  id,
  section: 1,
  position,
  kind: 'paragraph',
  level: null,
  marker: null,
  text,
  direction: directionOf(text, 'rtl'),
  styles: [],
  asset: null,
  source: null,
});

/** The text of a video for the reader. The segments are its blocks. */
function toSource(repository: MediaRepository, id: string, segments: TranscriptSegment[]): TextSource {
  const blocks = segments.map(toBlock);
  const byId = new Map(blocks.map((block) => [block.id, block]));
  const times = new Map(segments.map((segment) => [segment.id, segment.startMs]));
  return {
    outline: () => blocks.map((block) => ({ id: block.id, section: 1, direction: block.direction, length: block.text.length })),
    blocks: (ids) =>
      ids.flatMap((blockId) => byId.get(blockId) ?? []).sort((a, b) => a.position - b.position),
    marks: (ids) => repository.marks(id, ids),
    addMarks: (marks) => repository.addMarks(id, marks),
    removeMarks: (places) => repository.removeMarks(id, places),
    getPosition: () => {
      const media = repository.get(id);
      const segment = media && segments.findLast(({ startMs }) => startMs <= media.positionMs);
      return segment
        ? { blockId: segment.id, section: 1, token: media.positionToken, offset: 0, progress: 0 }
        : null;
    },
    savePosition: ({ blockId, token }) => {
      const time = times.get(blockId);
      if (time !== undefined) repository.savePosition(id, time, token);
    },
    contextOf(parts) {
      const own = surroundingSentence(parts);
      if (own === null) return null;
      const { position, text } = parts[0].block;
      if (own.length < text.trim().length) return own;
      // A segment is often only a part of a sentence.
      const near = blocks.slice(Math.max(0, position - 1), position + 2).map((block) => block.text);
      const joined = near.join(' ');
      return joined.length <= MAX_CONTEXT ? joined : own;
    },
  };
}

const isSame = (a: TranscriptSegment[], b: TranscriptSegment[]) =>
  a.length === b.length && a.every(({ id, text }, index) => id === b[index].id && text === b[index].text);

export function TranscriptScreen({ id }: { id: string }) {
  const router = useRouter();
  const { repository } = useMedia();
  const [media] = useState(() => repository.get(id));
  const [{ segments, version }, setText] = useState(() => ({ segments: repository.segments(id), version: 0 }));
  const back = () => (router.canGoBack() ? router.back() : router.replace('/videos'));

  // A segment may have been corrected on the screen above this one.
  useFocusEffect(
    useCallback(() => {
      const next = repository.segments(id);
      setText((current) =>
        isSame(current.segments, next) ? current : { segments: next, version: current.version + 1 }
      );
    }, [repository, id])
  );

  if (!media || segments.length === 0) {
    return (
      <View style={styles.missing}>
        <ThemedText>
          {!media
            ? 'This video no longer exists.'
            : 'It has no text yet.'}
        </ThemedText>
        <Button label="Back" onPress={back} />
      </View>
    );
  }
  // The page is given all segments when it opens, so new ones need a new page.
  return <Transcript key={version} media={media} segments={segments} onBack={back} />;
}

type TranscriptProps = { media: Media; segments: TranscriptSegment[]; onBack: () => void };

function Transcript({ media: { id, dictionaryId }, segments, onBack }: TranscriptProps) {
  const router = useRouter();
  const { repository } = useMedia();
  const source = useMemo(() => toSource(repository, id, segments), [repository, id, segments]);
  const text = useRef<InteractiveTextHandle>(null);

  const correct = () => {
    const segment = text.current?.selectedBlock();
    if (segment) router.push({ pathname: '/segment', params: { media: id, id: segment } });
    else Alert.alert('Choose the place first', 'Tap a word in the part you want to correct, then the pencil.');
  };

  return (
    <ReaderFrame
      ref={text}
      source={source}
      dictionaryId={dictionaryId}
      entryParams={{ media: id }}
      newEntryParams={(parts) => {
        const first = segments.find((segment) => segment.id === parts[0].block.id);
        const last = segments.find((segment) => segment.id === parts[parts.length - 1].block.id);
        return first && last
          ? { heardFrom: String(first.startMs), heardTo: String(last.endMs) }
          : ({} as Record<string, string>);
      }}
      backLabel="Back to the videos"
      onBack={onBack}>
      <MenuButton
        label="Correct the text"
        icon={{ ios: 'pencil', android: 'edit', web: 'edit' }}
        onPress={correct}
      />
    </ReaderFrame>
  );
}

const styles = StyleSheet.create({
  missing: {
    flex: 1,
    justifyContent: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
  },
});
