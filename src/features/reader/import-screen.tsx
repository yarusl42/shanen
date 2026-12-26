import { randomUUID } from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { Button } from '@/components/button';
import { DialogScreen, dialogStyles } from '@/components/dialog-screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useDictionaries } from '@/features/dictionaries/dictionary-provider';
import { useTheme } from '@/hooks/use-theme';

import { importEpub, MAX_EPUB_BYTES } from './epub';
import {
  detectFormat,
  openDocument,
  originalPath,
  originalSize,
  pickDocument,
  readOriginal,
  removeFolder,
  saveAssets,
  type PickedFile,
} from './files';
import {
  directionOf,
  ImportCancelled,
  ReaderImportError,
  throwIfCancelled,
  type ImportedDocument,
} from './model';
import { importPdf, MAX_PDF_BYTES, openPdf, type PageRange } from './pdf/import-pdf';
import { nativePdf } from './pdf/native';
import { useReaderRepository } from './reader-context';
import { importMarkdown } from './markdown';
import { importTxt } from './txt';

type Step =
  | { name: 'choose'; error?: string }
  | { name: 'busy'; label: string; done?: number; total?: number }
  | { name: 'pages'; fileName: string; total: number }
  | { name: 'preview'; fileName: string; document: ImportedDocument; error?: string };

/**
 * Imports a file into the active dictionary: choose, preview, confirm. `uri` is a file that was
 * opened from another app, which only skips the choosing.
 */
export function ReaderImportScreen({ uri }: { uri?: string }) {
  const router = useRouter();
  const { active } = useDictionaries();
  const repository = useReaderRepository();
  // The document belongs to the dictionary that was active when the import began.
  const [dictionary] = useState(active);
  const [step, setStep] = useState<Step>({ name: 'choose' });
  /** The import in progress. Its folder is removed unless it is published. */
  const current = useRef<{ id: string; controller: AbortController } | null>(null);

  const discard = () => {
    const pending = current.current;
    current.current = null;
    if (!pending) return;
    pending.controller.abort();
    try {
      removeFolder(pending.id);
    } catch (error) {
      console.warn('Could not remove the files', error); // The next start of the app tries again.
    }
  };
  useEffect(() => discard, []);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/reader'));

  /** Runs a part of the import. A result that comes after a cancellation is dropped. */
  const run = async (work: (id: string, signal: AbortSignal) => Promise<Step>) => {
    const pending = current.current;
    if (!pending) return;
    const { id, controller } = pending;
    try {
      const next = await work(id, controller.signal);
      throwIfCancelled(controller.signal);
      setStep(next);
    } catch (error) {
      if (error instanceof ImportCancelled || controller.signal.aborted) return;
      if (!(error instanceof ReaderImportError)) console.error('Could not import the file', error);
      discard();
      setStep({
        name: 'choose',
        error:
          error instanceof ReaderImportError
            ? error.message
            : 'Could not read this file. Check that there is enough free storage.',
      });
    }
  };

  const showProgress = (label: string, signal: AbortSignal) => (done: number, total: number) => {
    if (!signal.aborted) setStep({ name: 'busy', label, done, total });
  };

  const choose = async (pick: () => Promise<PickedFile | null>) => {
    let picked;
    try {
      picked = await pick();
    } catch (error) {
      console.error('Could not open the file picker', error);
      return setStep({ name: 'choose', error: 'Could not open this file.' });
    }
    if (picked === null) return;
    const { name: fileName, size, saveAs } = picked;
    current.current = { id: randomUUID(), controller: new AbortController() };
    setStep({ name: 'busy', label: 'Copying the file…' });
    await run(async (id, signal) => {
      if (size > MAX_PDF_BYTES) throw new ReaderImportError('This file is too large.');
      await saveAs(id);
      throwIfCancelled(signal);
      const bytes = originalSize(id); // Some apps do not report the size beforehand.
      if (bytes === 0) throw new ReaderImportError('This file is empty.');
      const format = detectFormat(id, fileName);
      if (format === 'pdf') {
        const total = await openPdf(nativePdf, originalPath(id), bytes);
        return { name: 'pages', fileName, total };
      }
      if (bytes > MAX_EPUB_BYTES) {
        throw new ReaderImportError(`This file is larger than ${MAX_EPUB_BYTES / 1024 / 1024} MB.`);
      }
      setStep({ name: 'busy', label: 'Reading the text…' });
      const content = await readOriginal(id);
      const document =
        format === 'epub'
          ? await importEpub(content, fileName, {
              signal,
              onProgress: showProgress('Reading the chapters…', signal),
            })
          : await (format === 'md' ? importMarkdown : importTxt)(content, fileName, signal);
      return { name: 'preview', fileName, document };
    });
  };

  const begin = useEffectEvent(() => {
    if (uri) void choose(() => openDocument(uri));
  });
  useEffect(() => {
    const timer = setTimeout(() => begin(), 0);
    return () => clearTimeout(timer);
  }, []);

  const readPages = async (fileName: string, total: number, range: PageRange) => {
    setStep({ name: 'busy', label: 'Reading the pages…' });
    await run(async (id, signal) => {
      if (!nativePdf) throw new Error('The PDF module is missing');
      const document = await importPdf(nativePdf, originalPath(id), fileName, total, range, {
        signal,
        onProgress: showProgress('Reading the pages…', signal),
      });
      return { name: 'preview', fileName, document };
    });
  };

  const publish = async (fileName: string, document: ImportedDocument, title: string) => {
    const pending = current.current;
    if (!pending) return;
    setStep({ name: 'busy', label: 'Saving…' });
    try {
      await saveAssets(pending.id, document.assets);
      throwIfCancelled(pending.controller.signal);
      repository.publish(pending.id, dictionary.id, document, { title, fileName });
      current.current = null; // Now it is a document, so its files stay.
      const missing = document.pages.some(({ status }) => status === 'missing');
      router.dismissTo('/reader');
      if (missing) router.push({ pathname: '/reader-pages', params: { id: pending.id } });
    } catch (error) {
      if (pending.controller.signal.aborted) return;
      console.error('Could not save the document', error);
      setStep({
        name: 'preview',
        fileName,
        document: { ...document, title },
        error: 'Could not save the text. Nothing was added. Check that there is enough free storage.',
      });
    }
  };

  if (step.name === 'preview') {
    return (
      <Preview
        dictionaryName={dictionary.name}
        document={step.document}
        error={step.error}
        onCancel={close}
        onConfirm={(title) => publish(step.fileName, step.document, title)}
      />
    );
  }
  if (step.name === 'pages') {
    return (
      <ChoosePages
        total={step.total}
        onCancel={close}
        onConfirm={(range) => readPages(step.fileName, step.total, range)}
      />
    );
  }

  return (
    <DialogScreen title="Import a text" closeLabel="Cancel" onClose={close}>
      <ScrollView contentContainerStyle={dialogStyles.form}>
        {step.name === 'busy' ? (
          <View style={styles.busy}>
            <ActivityIndicator size="large" />
            <ThemedText accessibilityLiveRegion="polite">{step.label}</ThemedText>
            {step.total !== undefined && step.total > 1 && (
              <ThemedText themeColor="textSecondary">
                {step.done} of {step.total}
              </ThemedText>
            )}
          </View>
        ) : (
          <>
            <ThemedText>
              Choose a text or Markdown file (UTF-8), an EPUB book without copy protection, or a PDF.
              It will be added to “{dictionary.name}”.
            </ThemedText>
            <ThemedText themeColor="textSecondary">
              The app keeps its own copy. The original file is not changed.
            </ThemedText>
            {step.error !== undefined && (
              <ThemedText themeColor="danger" accessibilityLiveRegion="polite">
                {step.error} Nothing was added.
              </ThemedText>
            )}
            <Button label="Choose file" primary onPress={() => choose(pickDocument)} />
          </>
        )}
      </ScrollView>
    </DialogScreen>
  );
}

type ChoosePagesProps = {
  total: number;
  onCancel: () => void;
  onConfirm: (range: PageRange) => void;
};

function ChoosePages({ total, onCancel, onConfirm }: ChoosePagesProps) {
  const [from, setFrom] = useState('1');
  const [to, setTo] = useState(String(total));
  const range = { from: Number(from), to: Number(to) };
  const valid =
    /^\d+$/.test(from) && /^\d+$/.test(to) && range.from >= 1 && range.from <= range.to && range.to <= total;

  return (
    <DialogScreen
      title="Pages"
      closeLabel="Cancel"
      onClose={onCancel}
      action={valid ? { label: 'Continue', onPress: () => onConfirm(range) } : undefined}>
      <ScrollView contentContainerStyle={dialogStyles.form} keyboardShouldPersistTaps="handled">
        <ThemedText>
          This PDF has {total} {total === 1 ? 'page' : 'pages'}. The text is taken out of the pages
          and shown like a book, without the original layout.
        </ThemedText>
        {total > 1 && (
          <View style={styles.range}>
            <Field label="From page" value={from} onChangeText={setFrom} number />
            <Field label="To page" value={to} onChangeText={setTo} number />
          </View>
        )}
        {!valid && (
          <ThemedText themeColor="danger" accessibilityLiveRegion="polite">
            Enter pages from 1 to {total}.
          </ThemedText>
        )}
      </ScrollView>
    </DialogScreen>
  );
}

type PreviewProps = {
  dictionaryName: string;
  document: ImportedDocument;
  error?: string;
  onCancel: () => void;
  onConfirm: (title: string) => void;
};

function Preview({ dictionaryName, document, error, onCancel, onConfirm }: PreviewProps) {
  const theme = useTheme();
  const [title, setTitle] = useState(document.title);
  const { blocks, pages, warnings, format } = document;
  const missing = pages.filter(({ status }) => status === 'missing').length;
  const chapters = new Set(blocks.map(({ section }) => section)).size;
  const texts = blocks.filter(({ kind }) => kind !== 'notice' && kind !== 'image');
  const label = missing === 0 ? 'Import' : `Import with ${missing} ${missing === 1 ? 'page' : 'pages'} missing`;

  return (
    <DialogScreen title="Import preview" closeLabel="Cancel" onClose={onCancel}>
      <ScrollView contentContainerStyle={dialogStyles.form} keyboardShouldPersistTaps="handled">
        <Field label="Title" value={title} onChangeText={setTitle} />
        <ThemedText>
          {format === 'epub' && `${chapters} ${chapters === 1 ? 'chapter' : 'chapters'}, `}
          {format === 'pdf' && `${pages.length} ${pages.length === 1 ? 'page' : 'pages'}, `}
          {texts.length} {texts.length === 1 ? 'paragraph' : 'paragraphs'}. It will be added to “
          {dictionaryName}”.
        </ThemedText>
        {warnings.map((warning) => (
          <ThemedText
            key={warning}
            style={[styles.warning, { backgroundColor: theme.warningBackground }]}>
            {warning}
          </ThemedText>
        ))}
        {missing > 0 && (
          <ThemedText>
            Pages without text will be marked in the text. After the import you can have the app recognize
            what is written on them.
          </ThemedText>
        )}
        {texts.length > 0 && (
          <View style={[styles.sample, { backgroundColor: theme.backgroundElement }]}>
            <ThemedText type="small" themeColor="textSecondary">
              How it begins
            </ThemedText>
            {texts.slice(0, 8).map(({ id, text, direction, kind }) => (
              <ThemedText
                key={id}
                numberOfLines={6}
                style={[direction === 'rtl' && styles.rtl, kind === 'heading' && dialogStyles.label]}>
                {/* Android goes by the first letter of a paragraph, see HebrewText. */}
                {directionOf(text) === 'rtl' ? text.replace(/^/gm, '\u200F') : text}
              </ThemedText>
            ))}
          </View>
        )}
        {error !== undefined && (
          <ThemedText themeColor="danger" accessibilityLiveRegion="polite">
            {error}
          </ThemedText>
        )}
        <Button label={label} primary disabled={title.trim() === ''} onPress={() => onConfirm(title)} />
      </ScrollView>
    </DialogScreen>
  );
}

type FieldProps = {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  number?: boolean;
};

function Field({ label, value, onChangeText, number = false }: FieldProps) {
  const theme = useTheme();
  return (
    <View style={styles.field}>
      <ThemedText type="smallBold">{label}</ThemedText>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        keyboardType={number ? 'number-pad' : 'default'}
        maxLength={number ? 6 : 200}
        style={[
          styles.input,
          { color: theme.text, backgroundColor: theme.backgroundElement },
          directionOf(value) === 'rtl' && styles.rtl,
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  busy: {
    alignItems: 'center',
    gap: Spacing.three,
    paddingTop: Spacing.six,
  },
  range: {
    flexDirection: 'row',
    gap: Spacing.three,
  },
  field: {
    flexGrow: 1,
    gap: Spacing.one,
  },
  input: {
    minHeight: 48,
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    fontSize: 16,
  },
  warning: {
    padding: Spacing.three,
    borderRadius: Spacing.two,
  },
  sample: {
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Spacing.three,
  },
  rtl: {
    writingDirection: 'rtl',
    textAlign: 'right',
  },
});
