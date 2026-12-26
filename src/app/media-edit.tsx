import { useLocalSearchParams } from 'expo-router';

import { MediaEditScreen } from '@/features/media/edit-screen';

export default function MediaEditRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <MediaEditScreen key={id} id={id} />;
}
