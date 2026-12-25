import { useLocalSearchParams } from 'expo-router';

import { PageReviewScreen } from '@/features/reader/page-review-screen';

export default function ReaderPageRoute() {
  const { id, page } = useLocalSearchParams<{ id: string; page: string }>();
  return <PageReviewScreen id={id} page={Number(page)} />;
}
