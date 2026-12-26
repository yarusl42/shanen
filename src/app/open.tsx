import { useLocalSearchParams } from 'expo-router';

import { fromFileParam } from '@/features/open/detect';
import { OpenScreen } from '@/features/open/open-screen';

export default function OpenRoute() {
  const { uri } = useLocalSearchParams<{ uri: string }>();
  return <OpenScreen key={uri} uri={fromFileParam(uri)} />;
}
