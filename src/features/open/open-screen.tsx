import { File } from 'expo-file-system';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { nativePdf } from '@/features/reader/pdf/native';

import { detectTarget, HEAD, isForeignFile, toFileParam } from './detect';

async function findTarget(uri: string) {
  const name = (await nativePdf?.getFileName(uri).catch(() => null)) ?? '';
  const handle = new File(uri).open();
  try {
    return detectTarget(handle.readBytesSync(HEAD), name);
  } finally {
    handle.close();
  }
}

/** Finds out what a file from another app is. Its own screen shows it before anything is added. */
export function OpenScreen({ uri }: { uri?: string }) {
  const router = useRouter();
  const [failed, setFailed] = useState(!isForeignFile(uri));

  useEffect(() => {
    if (!isForeignFile(uri)) return;
    let gone = false;
    findTarget(uri).then(
      (pathname) => {
        if (!gone) router.replace({ pathname, params: { uri: toFileParam(uri) } });
      },
      (error) => {
        console.warn('Could not open the file', error);
        if (!gone) setFailed(true);
      }
    );
    return () => {
      gone = true;
    };
  }, [uri, router]);

  return (
    <ThemedView style={styles.screen}>
      {failed ? (
        <>
          <ThemedText accessibilityLiveRegion="polite">This file could not be opened.</ThemedText>
          <Button label="Close" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        </>
      ) : (
        <ActivityIndicator size="large" />
      )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
  },
});
