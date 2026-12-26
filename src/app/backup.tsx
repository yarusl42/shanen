import { useLocalSearchParams } from 'expo-router';

import { BackupScreen } from '@/features/backup/backup-screen';
import { fromFileParam } from '@/features/open/detect';

/** `uri` is a file that was opened from another app. */
export default function BackupRoute() {
  const { uri } = useLocalSearchParams<{ uri?: string }>();
  return <BackupScreen key={uri} uri={fromFileParam(uri)} />;
}
