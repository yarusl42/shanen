import { useLocalSearchParams } from 'expo-router';

import { PagesScreen } from '@/features/reader/pages-screen';

export default function ReaderPagesRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PagesScreen id={id} />;
}
