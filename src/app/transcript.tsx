import { useLocalSearchParams } from 'expo-router';

import { TranscriptScreen } from '@/features/media/transcript-screen';

export default function TranscriptRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <TranscriptScreen key={id} id={id} />;
}
