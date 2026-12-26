import { useLocalSearchParams } from 'expo-router';

import { ReaderImportScreen } from '@/features/reader/import-screen';
import { fromFileParam } from '@/features/open/detect';

/** `uri` is a file that was opened from another app. */
export default function ReaderImportRoute() {
  const { uri } = useLocalSearchParams<{ uri?: string }>();
  return <ReaderImportScreen key={uri} uri={fromFileParam(uri)} />;
}
