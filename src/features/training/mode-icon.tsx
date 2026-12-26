import { SymbolView } from 'expo-symbols';
import type { ComponentProps } from 'react';

import type { ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import type { TrainingModeId } from './modes';

type Icon = ComponentProps<typeof SymbolView>['name'];

const ICONS: Record<TrainingModeId, Icon> = {
  FLASHCARD_HE_EN: { ios: 'rectangle.on.rectangle', android: 'style', web: 'style' },
  FLASHCARD_EN_HE: { ios: 'character.bubble', android: 'translate', web: 'translate' },
  TEXT_RECOGNITION: { ios: 'checklist', android: 'checklist', web: 'checklist' },
  PHONETIC_WRITING: { ios: 'keyboard', android: 'keyboard', web: 'keyboard' },
  LISTENING_TRANSLATION: { ios: 'ear', android: 'hearing', web: 'hearing' },
  AUDIO_DICTATION: { ios: 'headphones', android: 'headphones', web: 'headphones' },
  LISTENING_RECOGNITION: { ios: 'speaker.wave.2', android: 'volume_up', web: 'volume_up' },
};

/** Stands directly before the name of a mode, which says the same to a screen reader. */
export function ModeIcon({ mode, color = 'text' }: { mode: TrainingModeId; color?: ThemeColor }) {
  const theme = useTheme();
  return <SymbolView name={ICONS[mode]} tintColor={theme[color]} size={20} />;
}
