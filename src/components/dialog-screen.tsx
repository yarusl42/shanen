import type { PropsWithChildren } from 'react';
import { KeyboardAvoidingView, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';

type Props = PropsWithChildren<{
  title: string;
  closeLabel: string;
  onClose: () => void;
  action?: { label: string; onPress: () => void };
}>;

/** Full-screen dialog whose actions stay visible above the keyboard. */
export function DialogScreen({ title, closeLabel, onClose, action, children }: Props) {
  const insets = useSafeAreaInsets();

  return (
    <ThemedView
      style={[
        styles.screen,
        {
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}>
      <KeyboardAvoidingView behavior="padding" style={styles.content}>
        <View style={styles.bar}>
          <BarButton label={closeLabel} onPress={onClose} />
          <ThemedText accessibilityRole="header" numberOfLines={1} style={styles.title}>
            {title}
          </ThemedText>
          {action ? <BarButton {...action} /> : <View style={styles.barButton} />}
        </View>
        {children}
      </KeyboardAvoidingView>
    </ThemedView>
  );
}

function BarButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.barButton, pressed && dialogStyles.pressed]}>
      <ThemedText themeColor="accent" style={dialogStyles.label}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: 'center',
  },
  content: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.one,
  },
  barButton: {
    minWidth: 80,
    minHeight: 56,
    paddingHorizontal: Spacing.two,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    textAlign: 'center',
    fontSize: 18,
    fontWeight: 700,
  },
});

/** Shared by the contents of dialogs. */
export const dialogStyles = StyleSheet.create({
  form: {
    padding: Spacing.three,
    gap: Spacing.three,
  },
  delete: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontWeight: 700,
  },
  pressed: {
    opacity: 0.6,
  },
});
