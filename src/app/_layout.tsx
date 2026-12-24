import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'react-native';

import { DatabaseProvider } from '@/db/database-provider';
import { DictionaryProvider, useDictionaries } from '@/features/dictionaries/dictionary-provider';
import { VocabularyProvider } from '@/features/vocabulary/vocabulary-provider';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const colorScheme = useColorScheme();
  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <StatusBar style="auto" />
      <DatabaseProvider onSettled={SplashScreen.hide}>
        <DictionaryProvider>
          <Screens />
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
        <Stack.Screen name="index" />
        <Stack.Screen name="entry" options={{ presentation: 'modal' }} />
        <Stack.Screen name="dictionaries" options={{ presentation: 'modal' }} />
        <Stack.Screen name="dictionary" options={{ presentation: 'modal' }} />
        <Stack.Screen name="import" options={{ presentation: 'modal' }} />
      </Stack>
    </VocabularyProvider>
  );
}
