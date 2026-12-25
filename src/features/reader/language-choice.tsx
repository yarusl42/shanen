import { Choice } from '@/components/choice';
import { ThemedText } from '@/components/themed-text';

import type { RecognitionLanguages } from './pdf/recognition';

const LANGUAGES: { id: RecognitionLanguages; label: string }[] = [
  { id: 'heb+eng', label: 'Hebrew and English' },
  { id: 'heb', label: 'Only Hebrew' },
  { id: 'eng', label: 'Only English' },
];

type Props = { value: RecognitionLanguages; onChange: (value: RecognitionLanguages) => void };

/** What is written on a page. */
export function LanguageChoice({ value, onChange }: Props) {
  return (
    <>
      {LANGUAGES.map(({ id, label }) => (
        <Choice
          key={id}
          role="radio"
          label={label}
          selected={value === id}
          onPress={() => onChange(id)}
        />
      ))}
      <ThemedText type="small" themeColor="textSecondary">
        With one language there are fewer mistakes. Choose both only when both are on the page.
      </ThemedText>
    </>
  );
}
