import { useLocalSearchParams } from 'expo-router';

import { DictionaryScreen } from '@/features/dictionaries/dictionary-screen';

export default function DictionaryRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <DictionaryScreen id={id} />;
}
