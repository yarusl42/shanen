import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'react-native';

import { DatabaseProvider } from '@/db/database-provider';
import { DictionaryProvider, useDictionaries } from '@/features/dictionaries/dictionary-provider';
import { ExampleProvider } from '@/features/examples/example-provider';
import { PhoneticsProvider } from '@/features/phonetics/phonetics-provider';
import { ReminderProvider } from '@/features/reminders/reminder-provider';
import { SpeechProvider } from '@/features/speech/speech-provider';
import { TrainingProvider } from '@/features/training/training-provider';
import { TranslationProvider } from '@/features/translation/translation-provider';
import { VocabularyProvider } from '@/features/vocabulary/vocabulary-provider';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const colorScheme = useColorScheme();
  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <StatusBar style="auto" />
      <DatabaseProvider onSettled={SplashScreen.hide}>
        <DictionaryProvider>
          <TrainingProvider>
            <TranslationProvider>
              <PhoneticsProvider>
                <ExampleProvider>
                  <SpeechProvider>
                    <ReminderProvider>
                      <Screens />
                    </ReminderProvider>
                  </SpeechProvider>
                </ExampleProvider>
              </PhoneticsProvider>
            </TranslationProvider>
          </TrainingProvider>
        </DictionaryProvider>
      </DatabaseProvider>
    </ThemeProvider>
  );
}

function Screens() {
  const { active } = useDictionaries();
  return (
    <VocabularyProvider dictionaryId={active.id}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="entry" options={{ presentation: 'modal' }} />
        <Stack.Screen name="dictionaries" options={{ presentation: 'modal' }} />
        <Stack.Screen name="dictionary" options={{ presentation: 'modal' }} />
        <Stack.Screen name="import" options={{ presentation: 'modal' }} />
        <Stack.Screen name="translation" options={{ presentation: 'modal' }} />
        <Stack.Screen name="phonetics" options={{ presentation: 'modal' }} />
        <Stack.Screen name="examples" options={{ presentation: 'modal' }} />
        <Stack.Screen name="example-samples" options={{ presentation: 'modal' }} />
        <Stack.Screen name="speech" options={{ presentation: 'modal' }} />
        <Stack.Screen name="phonetics-samples" options={{ presentation: 'modal' }} />
        <Stack.Screen name="session" />
        <Stack.Screen name="read" />
        <Stack.Screen name="reader-import" options={{ presentation: 'modal' }} />
        <Stack.Screen name="reader-pages" options={{ presentation: 'modal' }} />
        <Stack.Screen name="reader-page" options={{ presentation: 'modal' }} />
        <Stack.Screen name="intervals" options={{ presentation: 'modal' }} />
        <Stack.Screen name="reminders" options={{ presentation: 'modal' }} />
      </Stack>
    </VocabularyProvider>
  );
}
