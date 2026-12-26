import { useLocalSearchParams, type Href } from 'expo-router';

import { EntryScreen } from '@/features/vocabulary/entry-screen';
import { VocabularyProvider } from '@/features/vocabulary/vocabulary-provider';

type Params = {
  id?: string;
  prefill?: string;
  language?: string;
  example?: string;
  /** Set by the reader or by a transcript, whose words go to the dictionary of the text. */
  dictionary?: string;
  reader?: string;
  media?: string;
  /** Where the word is said in the recording, in milliseconds. */
  heardFrom?: string;
  heardTo?: string;
};

export default function EntryRoute() {
  const { id, prefill, language, example, dictionary, reader, media, heardFrom, heardTo } =
    useLocalSearchParams<Params>();
  if (!dictionary || (!reader && !media)) return <EntryScreen id={id} prefill={prefill} />;
  const returnTo: Href = media
    ? { pathname: '/transcript', params: { id: media } }
    : { pathname: '/read', params: { id: reader } };
  const heard =
    media && Number(heardTo) > Number(heardFrom)
      ? { mediaId: media, startMs: Number(heardFrom), endMs: Number(heardTo) }
      : undefined;
  return (
    <VocabularyProvider dictionaryId={dictionary}>
      <EntryScreen
        id={id}
        prefill={prefill}
        language={language === 'hebrew' || language === 'english' ? language : undefined}
        example={example}
        heard={heard}
        returnTo={returnTo}
        returnParams={{ ...(media ? { media } : { reader: reader ?? '' }), dictionary }}
      />
    </VocabularyProvider>
  );
}
