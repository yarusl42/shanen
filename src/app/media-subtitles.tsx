import { useLocalSearchParams } from 'expo-router';

import { SubtitlesScreen } from '@/features/media/subtitles-screen';

export default function MediaSubtitlesRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <SubtitlesScreen key={id} id={id} />;
}
