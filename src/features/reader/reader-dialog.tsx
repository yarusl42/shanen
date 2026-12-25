import type { PropsWithChildren } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Props = PropsWithChildren<{ title: string; onClose: () => void }>;

/**
 * A dialog over the text. Not a system window, which would bring the system bars back. The reader
 * closes it with the back button of the phone.
 */
export function ReaderDialog({ title, onClose, children }: Props) {
  const theme = useTheme();
  return (
    <View style={styles.cover} accessibilityViewIsModal>
      <Pressable
        accessible={false}
        importantForAccessibility="no"
        onPress={onClose}
        style={[StyleSheet.absoluteFill, styles.backdrop]}
      />
      <View style={[styles.card, { backgroundColor: theme.background }]}>
        <ThemedText accessibilityRole="header" style={styles.title}>
          {title}
        </ThemedText>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
          {children}
        </ScrollView>
        <Button label="Close" onPress={onClose} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  cover: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    padding: Spacing.three,
  },
  backdrop: {
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  card: {
    maxHeight: '85%',
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: Spacing.three,
  },
  title: {
    fontSize: 18,
    fontWeight: 700,
  },
  scroll: {
    flexGrow: 0,
  },
  content: {
    gap: Spacing.three,
  },
});
