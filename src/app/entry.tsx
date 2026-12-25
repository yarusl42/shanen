import { useLocalSearchParams } from 'expo-router';

import { EntryScreen } from '@/features/vocabulary/entry-screen';
import { VocabularyProvider } from '@/features/vocabulary/vocabulary-provider';

type Params = {
  id?: string;
  prefill?: string;
  language?: string;
  example?: string;
  /** Set together by the reader, whose words go to the dictionary of the text. */
  reader?: string;
  dictionary?: string;
};

export default function EntryRoute() {
  const { id, prefill, language, example, reader, dictionary } = useLocalSearchParams<Params>();
  if (!reader || !dictionary) return <EntryScreen id={id} prefill={prefill} />;
  return (
    <VocabularyProvider dictionaryId={dictionary}>
      <EntryScreen
        id={id}
        prefill={prefill}
        language={language === 'hebrew' || language === 'english' ? language : undefined}
        example={example}
        returnTo={{ pathname: '/read', params: { id: reader } }}
        returnParams={{ reader, dictionary }}
      />
    </VocabularyProvider>
  );
}
