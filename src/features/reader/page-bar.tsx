import { useRef, useState } from 'react';
import { StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import type { PageInfo } from './interactive-text';

type Props = PageInfo & {
  onGoTo: (page: number) => void;
};

/** Which page of how many this is. Touching or dragging the bar goes to another page. */
export function PageBar({ page, pages, progress, rtl, onGoTo }: Props) {
  const theme = useTheme();
  const width = useRef(0);
  const [dragged, setDragged] = useState<number | null>(null);
  const known = pages > 0 && page > 0;
  const shown = dragged ?? page;
  const done = known ? shown / pages : progress;

  const pageAt = ({ nativeEvent }: GestureResponderEvent) => {
    const part = Math.max(0, Math.min(1, nativeEvent.locationX / Math.max(1, width.current)));
    return Math.max(1, Math.min(pages, Math.ceil((rtl ? 1 - part : part) * pages)));
  };
  const goTo = (next: number) => onGoTo(Math.max(1, Math.min(pages, next)));

  return (
    <>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Page"
        accessibilityValue={known ? { min: 1, max: pages, now: shown } : undefined}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={({ nativeEvent }) =>
          known && goTo(page + (nativeEvent.actionName === 'increment' ? 1 : -1))
        }
        onLayout={({ nativeEvent }) => (width.current = nativeEvent.layout.width)}
        onStartShouldSetResponder={() => known}
        onMoveShouldSetResponder={() => known}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(event) => setDragged(pageAt(event))}
        onResponderMove={(event) => setDragged(pageAt(event))}
        onResponderRelease={(event) => {
          goTo(pageAt(event));
          setDragged(null);
        }}
        onResponderTerminate={() => setDragged(null)}
        style={styles.touch}>
        <View
          pointerEvents="none"
          style={[styles.track, rtl && styles.rtl, { backgroundColor: theme.backgroundSelected }]}>
          <View style={{ backgroundColor: theme.accent, width: `${Math.min(1, done) * 100}%` }} />
        </View>
      </View>
      <ThemedText style={styles.label}>
        {known ? `Page ${shown} of ${pages}` : `${Math.round(progress * 100)}% · Counting pages…`}
      </ThemedText>
    </>
  );
}

const styles = StyleSheet.create({
  touch: {
    height: 40,
    justifyContent: 'center',
  },
  track: {
    height: Spacing.two,
    borderRadius: Spacing.one,
    overflow: 'hidden',
    flexDirection: 'row',
  },
  rtl: {
    flexDirection: 'row-reverse',
  },
  label: {
    textAlign: 'center',
  },
});
