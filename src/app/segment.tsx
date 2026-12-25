import { useLocalSearchParams } from 'expo-router';

import { SegmentScreen } from '@/features/media/segment-screen';

export default function SegmentRoute() {
  const { media, id } = useLocalSearchParams<{ media: string; id: string }>();
  return <SegmentScreen mediaId={media} id={id} />;
}
