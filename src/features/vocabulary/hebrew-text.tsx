import { StyleSheet } from 'react-native';

import { ThemedText, type ThemedTextProps } from '@/components/themed-text';

/** Hebrew text in a right-to-left paragraph, even when it starts with Latin letters or digits. */
export function HebrewText({ style, ...rest }: ThemedTextProps) {
  return <ThemedText style={[styles.rtl, style]} {...rest} />;
}

const styles = StyleSheet.create({
  rtl: {
    writingDirection: 'rtl',
    textAlign: 'right',
  },
});
