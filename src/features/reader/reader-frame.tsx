import { NavigationBar } from 'expo-navigation-bar';
import { useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SymbolView } from 'expo-symbols';
import { useCallback, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from 'react';
import { BackHandler, Pressable, StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import {
  InteractiveText,
  type InteractiveTextHandle,
  type PageInfo,
  type TextSource,
} from './interactive-text';
import { PageBar } from './page-bar';
import type { SelectedPart } from './render';
import { useFontSize } from './use-font-size';

/**
 * The blank strips above and below the text. A tap there opens the menu or the page bar, so they
 * must not cover any words.
 */
const MENU_ZONE = 44;

type Props = {
  source: TextSource;
  dictionaryId: string;
  entryParams: Record<string, string>;
  newEntryParams?: (parts: SelectedPart[]) => Record<string, string>;
  backLabel: string;
  onBack: () => void;
  /** More buttons for the menu. */
  children?: ReactNode;
  ref?: RefObject<InteractiveTextHandle | null>;
};

/** A text on the whole screen, page by page, with a menu above it and the page number below. */
export function ReaderFrame({ source, dictionaryId, entryParams, newEntryParams, backLabel, onBack, children, ref }: Props) {
  const theme = useTheme();
  const fontSize = useFontSize();
  const [panel, setPanel] = useState<'menu' | 'pages' | null>(null);
  const [focused, setFocused] = useState(true);
  const [info, setInfo] = useState<PageInfo>({ page: 0, pages: 0, progress: 0, rtl: false });
  const own = useRef<InteractiveTextHandle>(null);
  const text = ref ?? own;

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, [])
  );

  const change = useCallback(
    (next: typeof panel) => {
      setPanel(next);
      text.current?.send({ type: 'overlay', open: next !== null });
    },
    [text]
  );

  useFocusEffect(
    useCallback(() => {
      if (!panel) return;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        change(null);
        return true;
      });
      return () => subscription.remove();
    }, [panel, change])
  );

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      {focused && (
        <>
          <StatusBar hidden />
          <NavigationBar hidden />
        </>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Reader menu"
        accessibilityState={{ expanded: panel === 'menu' }}
        onPress={() => change(panel === 'menu' ? null : 'menu')}
        style={styles.zone}
      />
      <InteractiveText
        ref={text}
        source={source}
        dictionaryId={dictionaryId}
        fontSize={fontSize.value}
        entryParams={entryParams}
        newEntryParams={newEntryParams}
        onDismiss={() => setPanel(null)}
        onPage={setInfo}
        volumeKeys
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Page number"
        accessibilityState={{ expanded: panel === 'pages' }}
        onPress={() => change(panel === 'pages' ? null : 'pages')}
        style={styles.zone}
      />
      {panel === 'menu' && (
        <View style={[styles.menu, styles.top, { backgroundColor: theme.backgroundElement }]}>
          <MenuButton
            label={backLabel}
            icon={{ ios: 'arrow.left', android: 'arrow_back', web: 'arrow_back' }}
            onPress={onBack}
          />
          <View style={styles.gap} />
          {children}
          <MenuButton
            label="Smaller text"
            icon={{ ios: 'textformat.size.smaller', android: 'text_decrease', web: 'text_decrease' }}
            disabled={!fontSize.canShrink}
            onPress={fontSize.shrink}
          />
          <MenuButton
            label="Larger text"
            icon={{ ios: 'textformat.size.larger', android: 'text_increase', web: 'text_increase' }}
            disabled={!fontSize.canGrow}
            onPress={fontSize.grow}
          />
        </View>
      )}
      {panel === 'pages' && (
        <View style={[styles.menu, styles.bottom, { backgroundColor: theme.backgroundElement }]}>
          <PageBar {...info} onGoTo={(page) => text.current?.send({ type: 'goto', page })} />
        </View>
      )}
    </View>
  );
}

type MenuButtonProps = {
  label: string;
  icon: ComponentProps<typeof SymbolView>['name'];
  disabled?: boolean;
  onPress: () => void;
};

export function MenuButton({ label, icon, disabled = false, onPress }: MenuButtonProps) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.menuButton, (pressed || disabled) && styles.pressed]}>
      <SymbolView name={icon} tintColor={theme.text} size={26} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  zone: {
    height: MENU_ZONE,
  },
  menu: {
    position: 'absolute',
    left: Spacing.two,
    right: Spacing.two,
    borderRadius: Spacing.three,
    padding: Spacing.one,
    elevation: 6,
  },
  top: {
    top: MENU_ZONE,
    flexDirection: 'row',
  },
  bottom: {
    bottom: MENU_ZONE,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
  },
  gap: {
    flex: 1,
  },
  menuButton: {
    width: 56,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.4,
  },
});
