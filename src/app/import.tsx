import { useLocalSearchParams } from 'expo-router';

import { ImportScreen } from '@/features/transfer/import-screen';
import { fromFileParam } from '@/features/open/detect';

/** `uri` is a file that was opened from another app. */
export default function ImportRoute() {
  const { uri } = useLocalSearchParams<{ uri?: string }>();
  return <ImportScreen key={uri} uri={fromFileParam(uri)} />;
}
