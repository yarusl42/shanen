import { useLocalSearchParams } from 'expo-router';

import { EntryScreen } from '@/features/vocabulary/entry-screen';

export default function EntryRoute() {
  const { id, prefill } = useLocalSearchParams<{ id?: string; prefill?: string }>();
  return <EntryScreen id={id} prefill={prefill} />;
}
