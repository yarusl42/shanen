import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useDictionaries } from '@/features/dictionaries/dictionary-provider';
import { useVocabulary } from '@/features/vocabulary/vocabulary-provider';

import { saveDictionaryFile, shareDictionaryFile } from './files';
import { exportFileName, serializeDictionary } from './format';

/** Import into and export of the active dictionary. */
export function TransferActions() {
  const router = useRouter();
  const { active } = useDictionaries();
  const { repository } = useVocabulary();
  const [busy, setBusy] = useState(false);

  const run = async (target: 'share' | 'save') => {
    setBusy(true);
    try {
      const now = new Date();
      const name = exportFileName(active.name, now);
      // Oldest first, so that importing the file recreates the same order.
      const content = serializeDictionary(active.name, repository.search('').reverse(), now);
      if (target === 'share') {
        await shareDictionaryFile(name, content);
      } else if (await saveDictionaryFile(name, content)) {
        Alert.alert('Dictionary saved', name);
      }
    } catch (error) {
      console.error('Export failed', error);
      Alert.alert('Could not export the dictionary', 'Your words are unchanged. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const chooseTarget = () =>
    Alert.alert(
      `Export “${active.name}”`,
      'The file contains the words and examples of this dictionary only.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Save to folder', onPress: () => run('save') },
        { text: 'Share', onPress: () => run('share') },
      ],
      { cancelable: true }
    );

  return (
    <View style={styles.section}>
      <ThemedText type="small" themeColor="textSecondary">
        Transfer “{active.name}”
      </ThemedText>
      <Button label="Import from file" onPress={() => router.push('/import')} />
      <Button label="Export to file" onPress={chooseTarget} disabled={busy} />
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.two,
    paddingTop: Spacing.four,
  },
});
