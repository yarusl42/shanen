import { useEventListener } from 'expo';
import { useKeepAwake } from 'expo-keep-awake';
import { useFocusEffect, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { ProgressBar } from '@/components/progress-bar';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { Media, TranscriptSegment } from '@/db/schema';
import { InteractiveText, type InteractiveTextHandle, type TextSource } from '@/features/reader/interactive-text';
import { directionOf, type Block } from '@/features/reader/model';
import { surroundingSentence, toChunks } from '@/features/reader/render';
import { useFontSize } from '@/features/reader/use-font-size';
import { useTheme } from '@/hooks/use-theme';

import { mediaExists, mediaUri } from './files';
import { describeJob, describeStatus, LANGUAGE_NAMES, languageName, PROBLEMS } from './labels';
import { useMedia } from './media-provider';
import { formatTime, segmentAt } from './plan';
import { goTo } from './playback';
import type { Language, MediaRepository } from './repository';

const SKIP = 5;
/** Neighbours shown to the translator and the example writer along with a short segment. */
const MAX_CONTEXT = 300;

export function WatchScreen({ id }: { id: string }) {
  const router = useRouter();
  const { repository } = useMedia();
  const [media] = useState(() => repository.get(id));
  if (!media) {
    return (
      <View style={styles.missing}>
        <ThemedText>This recording no longer exists.</ThemedText>
        <Button label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/media'))} />
      </View>
    );
  }
  return <OpenMedia initial={media} />;
}

const toBlock = ({ id, text }: TranscriptSegment, position: number): Block => ({
  id,
  section: 1,
  position,
  kind: 'paragraph',
  level: null,
  marker: null,
  text,
  direction: directionOf(text, 'rtl'),
  styles: [],
  asset: null,
  source: null,
});

/** The transcript as text for the reader. The segments are its blocks. */
function toSource(repository: MediaRepository, id: string, segments: TranscriptSegment[]): TextSource {
  const blocks = segments.map(toBlock);
  const byId = new Map(blocks.map((block) => [block.id, block]));
  const times = new Map(segments.map((segment) => [segment.id, formatTime(segment.startMs)]));
  return {
    outline: () => blocks.map((block) => ({ id: block.id, section: 1, length: block.text.length })),
    blocks: (ids) =>
      ids.flatMap((blockId) => byId.get(blockId) ?? []).sort((a, b) => a.position - b.position),
    marks: (ids) => repository.marks(id, ids),
    addMarks: (marks) => repository.addMarks(id, marks),
    removeMarks: (places) => repository.removeMarks(id, places),
    // The player decides what is shown.
    getPosition: () => null,
    savePosition: () => {},
    timeOf: (blockId) => times.get(blockId),
    contextOf(parts) {
      const own = surroundingSentence(parts);
      if (own === null) return null;
      const { position, text } = parts[0].block;
      if (own.length < text.trim().length) return own;
      // A segment is often only a part of a sentence.
      const near = blocks.slice(Math.max(0, position - 1), position + 2).map((block) => block.text);
      const joined = near.join(' ');
      return joined.length <= MAX_CONTEXT ? joined : own;
    },
  };
}

function OpenMedia({ initial }: { initial: Media }) {
  const { id, dictionaryId } = initial;
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { repository, service, job } = useMedia();
  const fontSize = useFontSize();
  const [exists] = useState(() => mediaExists(id));
  /** Raised to read the media and its transcript again. */
  const [version, setVersion] = useState(0);
  const ownJob = job?.mediaId === id ? job : null;
  const running = ownJob !== null && ownJob.step !== 'ended';
  const step = ownJob?.step;

  const media = useMemo(
    () => repository.get(id) ?? initial,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [repository, id, initial, version, ownJob]
  );
  const segments = useMemo(
    () => repository.segments(id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [repository, id, version, media.transcribedMs, media.status]
  );
  const source = useMemo(() => toSource(repository, id, segments), [repository, id, segments]);
  const chunkOf = useMemo(() => {
    const chunks = toChunks(source.outline());
    return new Map(chunks.flatMap(({ ids }, index) => ids.map((block) => [block, index] as const)));
  }, [source]);

  // A segment may have been corrected on the screen above this one.
  useFocusEffect(useCallback(() => setVersion((current) => current + 1), []));

  // Player -------------------------------------------------------------------------------------

  const text = useRef<InteractiveTextHandle>(null);
  const shown = useRef<string | null>(null);
  const [time, setTime] = useState(initial.positionMs);
  const [playing, setPlaying] = useState(false);
  const [broken, setBroken] = useState(false);
  const latestTime = useRef(initial.positionMs);

  const player = useVideoPlayer(exists ? { uri: mediaUri(id) } : null, (created) => {
    created.timeUpdateEventInterval = 0.25;
    created.currentTime = initial.positionMs / 1000;
  });

  const showTime = useCallback(
    /** With `scroll` the segment is brought into view even when it was shown before. */
    (ms: number, scroll: boolean) => {
      setTime(ms);
      latestTime.current = ms;
      const segment = segments[segmentAt(segments, ms)]?.id ?? null;
      if (segment === shown.current && !(scroll && segment !== null)) return;
      shown.current = segment;
      text.current?.send({
        type: 'current',
        block: segment,
        chunk: (segment !== null && chunkOf.get(segment)) || 0,
        scroll: segment !== null,
      });
    },
    [segments, chunkOf]
  );

  useEventListener(player, 'timeUpdate', ({ currentTime }) => showTime(currentTime * 1000, false));
  useEventListener(player, 'playingChange', ({ isPlaying }) => {
    setPlaying(isPlaying);
    if (!isPlaying) repository.savePosition(id, latestTime.current);
  });
  useEventListener(player, 'statusChange', ({ status }) => setBroken(status === 'error'));

  useFocusEffect(
    useCallback(
      () => () => {
        try {
          player.pause();
        } catch {
          // Already released, when the whole screen is closed.
        }
        repository.savePosition(id, latestTime.current);
      },
      [player, repository, id]
    )
  );
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') repository.savePosition(id, latestTime.current);
    });
    return () => subscription.remove();
  }, [repository, id]);

  const seek = (ms: number, play = false) => {
    const target = Math.max(0, Math.min(media.durationMs, ms));
    goTo(player, target);
    if (play) player.play();
    showTime(target, true);
  };

  const togglePlaying = () => {
    if (player.playing) return player.pause();
    if (latestTime.current >= media.durationMs - 300) seek(0);
    player.play();
  };

  // Transcript ---------------------------------------------------------------------------------

  const transcribe = (anyLanguage = false) => {
    if (service.isRunning()) {
      return Alert.alert('Another transcript is being made', 'Only one at a time. Try again when it is done.');
    }
    player.pause();
    service.start(id, { anyLanguage });
  };

  const startOver = (language: Language) => {
    const run = () => {
      repository.startOver(id, language);
      setVersion((current) => current + 1);
      transcribe();
    };
    if (service.isRunning()) return transcribe(); // Only explains why not.
    if (segments.length === 0) return run();
    const changes = repository.countChanges(id);
    Alert.alert(
      'Make the transcript again?',
      `The present one is removed${
        changes > 0 ? `, with your corrections and added niqqud (${changes})` : ''
      }.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Make again', style: 'destructive', onPress: run },
      ]
    );
  };

  const options = () =>
    Alert.alert(media.title, `Spoken language: ${LANGUAGE_NAMES[media.language]}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: `As ${LANGUAGE_NAMES[media.language === 'he' ? 'en' : 'he']}`,
        onPress: () => startOver(media.language === 'he' ? 'en' : 'he'),
      },
      { text: 'Make transcript again', onPress: () => startOver(media.language) },
    ]);

  const currentSegment = segments[segmentAt(segments, time)];
  const correct = () => {
    if (!currentSegment) return;
    player.pause();
    router.push({ pathname: '/segment', params: { media: id, id: currentSegment.id } });
  };

  return (
    <View style={[styles.screen, { backgroundColor: theme.background, paddingTop: insets.top }]}>
      {running && <StayAwake />}
      <View style={styles.bar}>
        <IconButton
          label="Back"
          icon={{ ios: 'arrow.left', android: 'arrow_back', web: 'arrow_back' }}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/media'))}
        />
        <ThemedText accessibilityRole="header" numberOfLines={1} style={styles.title}>
          {media.title}
        </ThemedText>
        <IconButton
          label="Smaller text"
          icon={{ ios: 'textformat.size.smaller', android: 'text_decrease', web: 'text_decrease' }}
          disabled={!fontSize.canShrink}
          onPress={fontSize.shrink}
        />
        <IconButton
          label="Larger text"
          icon={{ ios: 'textformat.size.larger', android: 'text_increase', web: 'text_increase' }}
          disabled={!fontSize.canGrow}
          onPress={fontSize.grow}
        />
        {!running && segments.length > 0 && (
          <IconButton
            label="Transcript options"
            icon={{ ios: 'ellipsis', android: 'more_vert', web: 'more_vert' }}
            onPress={options}
          />
        )}
      </View>

      {exists ? (
        <>
          {media.kind === 'video' && (
            <VideoView
              player={player}
              nativeControls={false}
              contentFit="contain"
              style={[styles.video, { height: Math.min(260, height * 0.3) }]}
            />
          )}
          {broken && (
            <ThemedText themeColor="danger" style={styles.note}>
              This phone cannot play this file.
            </ThemedText>
          )}
          <Seeker time={time} duration={media.durationMs} onSeek={seek} />
          <View style={styles.controls}>
            <IconButton
              label={`Back ${SKIP} seconds`}
              icon={{ ios: 'gobackward.5', android: 'replay_5', web: 'replay_5' }}
              onPress={() => seek(latestTime.current - SKIP * 1000)}
            />
            <IconButton
              label={playing ? 'Pause' : 'Play'}
              icon={
                playing
                  ? { ios: 'pause.fill', android: 'pause', web: 'pause' }
                  : { ios: 'play.fill', android: 'play_arrow', web: 'play_arrow' }
              }
              large
              onPress={togglePlaying}
            />
            <IconButton
              label={`Forward ${SKIP} seconds`}
              icon={{ ios: 'goforward.5', android: 'forward_5', web: 'forward_5' }}
              onPress={() => seek(latestTime.current + SKIP * 1000)}
            />
            <IconButton
              label="Correct this part of the transcript"
              icon={{ ios: 'pencil', android: 'edit', web: 'edit' }}
              disabled={!currentSegment || running}
              onPress={correct}
            />
          </View>
        </>
      ) : (
        <ThemedText themeColor="textSecondary" style={styles.note}>
          The {media.kind === 'video' ? 'video' : 'recording'} itself is not on this phone. Its
          transcript still works.
        </ThemedText>
      )}

      {(running || media.status !== 'done' || (ownJob?.problem ?? null) !== null) && (
        <View style={[styles.panel, { backgroundColor: theme.backgroundElement }]}>
          {running && ownJob ? (
            <>
              <ThemedText accessibilityLiveRegion="polite">{describeJob(ownJob)}</ThemedText>
              <ProgressBar label="Transcript" value={ownJob.progress} />
              <ThemedText type="small" themeColor="textSecondary">
                This can take longer than the recording itself, and moves on in steps of about half a minute
                of speech. Keep the app open.
              </ThemedText>
              <Button label="Stop" disabled={step === 'stopping'} onPress={service.stop} />
            </>
          ) : (
            <NextStep
              media={media}
              heard={ownJob?.problem === 'other-language' ? (ownJob.heard ?? '') : null}
              message={
                ownJob?.problem && ownJob.problem !== 'other-language' && ownJob.problem !== 'model-missing'
                  ? PROBLEMS[ownJob.problem]
                  : null
              }
              canStart={exists}
              onStart={transcribe}
              onOther={() => startOver(media.language === 'he' ? 'en' : 'he')}
            />
          )}
        </View>
      )}
      {media.status === 'done' && segments.length === 0 && (
        <ThemedText themeColor="textSecondary" style={styles.note}>
          No speech was found in this {media.kind === 'video' ? 'video' : 'recording'}.
        </ThemedText>
      )}

      {segments.length > 0 && (
        <InteractiveText
          // The page is given all segments when it opens, so new ones need a new page.
          key={`${segments.length}-${version}`}
          ref={text}
          source={source}
          dictionaryId={dictionaryId}
          fontSize={fontSize.value}
          entryParams={{ media: id }}
          newEntryParams={(parts) => {
            const first = segments.find((segment) => segment.id === parts[0].block.id);
            const last = segments.find((segment) => segment.id === parts[parts.length - 1].block.id);
            return exists && first && last
              ? { heardFrom: String(first.startMs), heardTo: String(last.endMs) }
              : ({} as Record<string, string>);
          }}
          onTime={(block) => {
            const segment = segments.find((candidate) => candidate.id === block);
            if (segment && exists) seek(segment.startMs, true);
          }}
        />
      )}
    </View>
  );
}

/** Writing a transcript stops when the phone falls asleep. */
function StayAwake() {
  useKeepAwake();
  return null;
}

type NextStepProps = {
  media: Media;
  /** The language that was heard instead of the chosen one. */
  heard: string | null;
  message: string | null;
  canStart: boolean;
  onStart: (anyLanguage?: boolean) => void;
  onOther: () => void;
};

/** What the user can do about a transcript that is not finished. */
function NextStep({ media, heard, message, canStart, onStart, onOther }: NextStepProps) {
  const router = useRouter();
  const { modelState } = useMedia();
  const language = LANGUAGE_NAMES[media.language];
  if (heard !== null) {
    const other = media.language === 'he' ? 'en' : 'he';
    return (
      <>
        <ThemedText accessibilityLiveRegion="polite">
          This sounds like {languageName(heard)}, not {language}. The app writes down Hebrew and English
          only.
        </ThemedText>
        {heard === other && (
          <Button label={`Write it down as ${LANGUAGE_NAMES[other]}`} primary onPress={onOther} />
        )}
        <Button label={`It is ${language}, go on`} onPress={() => onStart(true)} />
      </>
    );
  }
  return (
    <>
      {message !== null && (
        <ThemedText themeColor="danger" accessibilityLiveRegion="polite">
          {message}
        </ThemedText>
      )}
      <ThemedText>{describeStatus(media)}</ThemedText>
      {modelState.model !== 'ready' ? (
        <>
          <ThemedText type="small" themeColor="textSecondary">
            Transcripts need speech models, a one-time download.
          </ThemedText>
          <Button label="Set up transcripts" primary onPress={() => router.push('/transcription')} />
        </>
      ) : (
        <Button
          label={media.status === 'partial' ? 'Continue the transcript' : 'Make a transcript'}
          primary
          disabled={!canStart}
          onPress={() => onStart()}
        />
      )}
    </>
  );
}

/** Shows how far the recording is. Tapping or dragging goes there. */
function Seeker({ time, duration, onSeek }: { time: number; duration: number; onSeek: (ms: number) => void }) {
  const [width, setWidth] = useState(1);
  const go = (x: number) => onSeek((x / width) * duration);
  return (
    <View style={styles.seeker}>
      <ThemedText type="small" style={styles.time}>
        {formatTime(time)}
      </ThemedText>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Position"
        accessibilityValue={{ text: `${formatTime(time)} of ${formatTime(duration)}` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={({ nativeEvent }) =>
          onSeek(time + (nativeEvent.actionName === 'increment' ? 1 : -1) * SKIP * 1000)
        }
        onLayout={({ nativeEvent }) => setWidth(Math.max(1, nativeEvent.layout.width))}
        onStartShouldSetResponder={() => true}
        onResponderRelease={({ nativeEvent }) => go(nativeEvent.locationX)}
        onResponderMove={({ nativeEvent }) => go(nativeEvent.locationX)}
        style={styles.touch}>
        <View pointerEvents="none">
          <ProgressBar label="Position" value={duration > 0 ? time / duration : 0} />
        </View>
      </View>
      <ThemedText type="small" style={styles.time}>
        {formatTime(duration)}
      </ThemedText>
    </View>
  );
}

type IconButtonProps = {
  label: string;
  icon: React.ComponentProps<typeof SymbolView>['name'];
  disabled?: boolean;
  large?: boolean;
  onPress: () => void;
};

function IconButton({ label, icon, disabled = false, large = false, onPress }: IconButtonProps) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.icon, (pressed || disabled) && styles.pressed]}>
      <SymbolView name={icon} tintColor={large ? theme.accent : theme.text} size={large ? 40 : 24} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  missing: {
    flex: 1,
    justifyContent: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.one,
  },
  title: {
    flex: 1,
    fontWeight: 700,
  },
  video: {
    width: '100%',
    backgroundColor: '#000000',
  },
  note: {
    padding: Spacing.three,
  },
  seeker: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  time: {
    fontVariant: ['tabular-nums'],
  },
  touch: {
    flex: 1,
    height: 40,
    justifyContent: 'center',
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
  },
  icon: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.4,
  },
  panel: {
    gap: Spacing.two,
    margin: Spacing.three,
    padding: Spacing.three,
    borderRadius: Spacing.three,
  },
});
