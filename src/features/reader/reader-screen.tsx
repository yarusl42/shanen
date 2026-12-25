import { NavigationBar } from 'expo-navigation-bar';
import { useFocusEffect, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SymbolView } from 'expo-symbols';
import { useCallback, useMemo, useRef, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { ReaderDocument } from '@/db/schema';
import { useTheme } from '@/hooks/use-theme';

import { readImage } from './files';
import { InteractiveText, type InteractiveTextHandle, type TextSource } from './interactive-text';
import { useReaderRepository } from './reader-context';
import type { ReaderRepository } from './repository';
import { useFontSize } from './use-font-size';

/** The blank strip above the text. A tap there opens the menu, so it must not cover any words. */
const MENU_ZONE = 44;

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

function OpenDocument({ document }: { document: ReaderDocument }) {
  const { id, dictionaryId } = document;
  const router = useRouter();
  const theme = useTheme();
  const repository = useReaderRepository();
  const source = useMemo(() => toSource(repository, id), [repository, id]);
  const fontSize = useFontSize();
  const [menu, setMenu] = useState(false);
  const [focused, setFocused] = useState(true);
  const text = useRef<InteractiveTextHandle>(null);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, [])
  );

  const changeMenu = useCallback((open: boolean) => {
    setMenu(open);
    text.current?.send({ type: 'overlay', open });
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!menu) return;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        changeMenu(false);
        return true;
      });
      return () => subscription.remove();
    }, [menu, changeMenu])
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
        accessibilityState={{ expanded: menu }}
        onPress={() => changeMenu(!menu)}
        style={styles.zone}
      />
      <InteractiveText
        ref={text}
        source={source}
        dictionaryId={dictionaryId}
        fontSize={fontSize.value}
        entryParams={{ reader: id }}
        onDismiss={() => setMenu(false)}
      />
      {menu && (
        <View style={[styles.menu, { backgroundColor: theme.backgroundElement }]}>
          <MenuButton
            label="Back to the library"
            icon={{ ios: 'arrow.left', android: 'arrow_back', web: 'arrow_back' }}
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/reader'))}
          />
          <View style={styles.gap} />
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
    </View>
  );
}

type MenuButtonProps = {
  label: string;
  icon: React.ComponentProps<typeof SymbolView>['name'];
  disabled?: boolean;
  onPress: () => void;
};

function MenuButton({ label, icon, disabled = false, onPress }: MenuButtonProps) {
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
  missing: {
    flex: 1,
    justifyContent: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
  },
  zone: {
    height: MENU_ZONE,
  },
  menu: {
    position: 'absolute',
    top: MENU_ZONE,
    left: Spacing.two,
    right: Spacing.two,
    flexDirection: 'row',
    borderRadius: Spacing.three,
    padding: Spacing.one,
    elevation: 6,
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
