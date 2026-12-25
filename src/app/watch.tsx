import { useLocalSearchParams } from 'expo-router';

import { WatchScreen } from '@/features/media/watch-screen';

export default function WatchRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <WatchScreen key={id} id={id} />;
}
