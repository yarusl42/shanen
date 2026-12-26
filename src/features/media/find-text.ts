import type { Segment } from './segments';
import { decodeSubtitles, MAX_SUBTITLE_BYTES, parseSubtitleFile } from './subtitles';
import { fileModel, youTubeModel } from './text-source';
import type { Language } from './repository';
import { chooseSubtitles, readSubtitles, readYouTubeVideo, YouTubeError, type YouTubeVideo } from './youtube';

/** A text that can be given to a video. `model` tells where it comes from. */
export type FoundText = { segments: Segment[]; model: string };

/** The message is shown to the user. */
export class SubtitleError extends Error {}

export const NO_CONNECTION = 'This address could not be reached. Check it and the internet connection.';
export const REFUSED =
  'YouTube did not let the app read this video. Trying again another day may work, or add subtitles from a file or link.';
const NOT_SUBTITLES = 'There are no subtitles in this. The app reads SRT, WebVTT and plain text files.';
const TIMEOUT = 20_000;

export function readSubtitleFile(bytes: Uint8Array): FoundText {
  if (bytes.length > MAX_SUBTITLE_BYTES) throw new SubtitleError('This file is too large for subtitles.');
  const text = decodeSubtitles(bytes);
  const file = text === null ? null : parseSubtitleFile(text);
  if (file === null) throw new SubtitleError(NOT_SUBTITLES);
  return { segments: file.segments, model: fileModel(file.timed) };
}

/** Reads a file of subtitles from the internet. */
export async function readSubtitleLink(link: string): Promise<FoundText> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT);
  let bytes;
  try {
    // Android does not let apps read without encryption.
    const response = await fetch(link.replace(/^http:/i, 'https:'), { signal: controller.signal });
    if (/^text\/html/i.test(response.headers.get('content-type') ?? '')) {
      throw new SubtitleError('This link opens a web page. Use the link that downloads the subtitles themselves.');
    }
    if (!response.ok) throw new SubtitleError(NO_CONNECTION);
    if (Number(response.headers.get('content-length')) > MAX_SUBTITLE_BYTES) {
      throw new SubtitleError('This file is too large for subtitles.');
    }
    bytes = new Uint8Array(await response.arrayBuffer());
  } catch (error) {
    throw error instanceof SubtitleError ? error : new SubtitleError(NO_CONNECTION);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
  return readSubtitleFile(bytes);
}

/** The subtitles of a video that was already looked up. Null when it has none in this language. */
export async function findYouTubeText(video: YouTubeVideo, language: Language): Promise<FoundText | null> {
  const track = chooseSubtitles(video.subtitles, language);
  if (!track) return null;
  const segments = await readSubtitles(track);
  return segments.length > 0 ? { segments, model: youTubeModel(track.language, track.automatic) } : null;
}

export async function readYouTubeText(videoId: string, language: Language): Promise<FoundText> {
  let found;
  try {
    found = await findYouTubeText(await readYouTubeVideo(videoId), language);
  } catch (error) {
    if (!(error instanceof YouTubeError)) throw error;
    if (error.problem === 'offline') throw new SubtitleError(NO_CONNECTION);
    throw new SubtitleError(REFUSED);
  }
  if (!found) throw new SubtitleError(`YouTube has no ${language === 'he' ? 'Hebrew' : 'English'} subtitles for this video.`);
  return found;
}
