import { StyleSheet } from 'react-native';

import { ThemedText, type ThemedTextProps } from '@/components/themed-text';

type Props = Omit<ThemedTextProps, 'children'> & { children: string };

/**
 * Hebrew text in right-to-left paragraphs, even when one starts with Latin letters or digits.
 * Android ignores `writingDirection` and goes by the first letter, so every paragraph gets an
 * invisible right-to-left mark. It is only added for display.
 */
export function HebrewText({ style, children, ...rest }: Props) {
  return (
    <ThemedText style={[styles.rtl, style]} {...rest}>
      {children.replace(/^/gm, '\u200F')}
    </ThemedText>
  );
}

const styles = StyleSheet.create({
  rtl: {
    writingDirection: 'rtl',
    textAlign: 'right',
  },
});
