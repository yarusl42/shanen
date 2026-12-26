import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { ReaderDocument } from '@/db/schema';

import { readImage } from './files';
import type { TextSource } from './interactive-text';
import { useReaderRepository } from './reader-context';
import { ReaderFrame } from './reader-frame';
import type { ReaderRepository } from './repository';

export function ReaderScreen({ id }: { id: string }) {
  const router = useRouter();
  const repository = useReaderRepository();
  const [document] = useState(() => repository.get(id));

  if (!document) {
    return (
      <View style={styles.missing}>
        <ThemedText>This text no longer exists.</ThemedText>
        <Button label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/reader'))} />
      </View>
    );
  }
  return <OpenDocument document={document} />;
}

const toSource = (repository: ReaderRepository, id: string): TextSource => ({
  outline: () => repository.outline(id),
  blocks: (ids) => repository.blocks(id, ids),
  marks: (blockIds) => repository.marks(id, blockIds),
  addMarks: (marks) => repository.addMarks(id, marks),
  removeMarks: (places) => repository.removeMarks(id, places),
  getPosition: () => repository.getPosition(id),
  savePosition: (position) => repository.savePosition(id, position),
  image: (asset) => readImage(id, asset),
});

function OpenDocument({ document: { id, dictionaryId } }: { document: ReaderDocument }) {
  const router = useRouter();
  const repository = useReaderRepository();
  const source = useMemo(() => toSource(repository, id), [repository, id]);

  return (
    <ReaderFrame
      source={source}
      dictionaryId={dictionaryId}
      entryParams={{ reader: id }}
      backLabel="Back to the library"
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/reader'))}
    />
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
