import { useLocalSearchParams } from 'expo-router';

import { ReaderScreen } from '@/features/reader/reader-screen';

export default function ReadRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ReaderScreen key={id} id={id} />;
}
