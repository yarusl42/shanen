import type { Language } from './repository';
import { joinSubtitles, type Segment } from './segments';

/** Written by a person or by YouTube, in the language that is spoken. */
export type Subtitles = { language: string; automatic: boolean; url: string };
export type YouTubeVideo = {
  id: string;
  title: string;
  durationMs: number;
  subtitles: Subtitles[];
};

/** `refused`: YouTube wants someone to sign in, often to see that no program is asking. */
export type YouTubeProblem = 'offline' | 'unavailable' | 'refused';
export class YouTubeError extends Error {
  constructor(readonly problem: YouTubeProblem) {
    super(problem);
  }
}

const HOSTS = /^(?:(?:www|m|music)\.)?(?:youtube\.com|youtube-nocookie\.com)$/;
const ID = /^[\w-]{11}$/;
const TIMEOUT = 20_000;

/** The id of the video in any kind of YouTube link, or null. */
export function getYouTubeId(link: string): string | null {
  const match = /^https?:\/\/([^/?#]+)([^?#]*)(?:\?([^#]*))?/i.exec(link.trim());
  if (!match) return null;
  const [, host, path, query = ''] = match;
  const parts = path.split('/').filter(Boolean);
  let id: string | undefined;
  if (host.toLowerCase() === 'youtu.be') id = parts[0];
  else if (HOSTS.test(host.toLowerCase())) {
    id = ['shorts', 'live', 'embed', 'v'].includes(parts[0]) ? parts[1] : /(?:^|&)v=([^&]+)/.exec(query)?.[1];
  }
  return id && ID.test(id) ? id : null;
}

export const getYouTubeAddress = (id: string) => `https://www.youtube.com/watch?v=${id}`;
export const getYouTubeThumbnail = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

/**
 * YouTube has no official way to read subtitles without an account. These are the questions its own
 * apps ask, so they can stop working at any time.
 */
const CLIENTS = [
  { clientName: 'ANDROID', clientVersion: '20.10.38', androidSdkVersion: 34 },
  { clientName: 'IOS', clientVersion: '20.10.4', deviceModel: 'iPhone16,2' },
];

type Answer = {
  playabilityStatus?: { status?: string; reason?: string };
  videoDetails?: { title?: string; lengthSeconds?: string };
  captions?: {
    playerCaptionsTracklistRenderer?: {
      captionTracks?: { baseUrl?: string; languageCode?: string; kind?: string }[];
    };
  };
};

/** Only YouTube's own servers are asked, whatever its answers say. */
const isYouTubeUrl = (url: string | undefined): url is string => /^https:\/\/www\.youtube\.com[/?]/.test(url ?? '');

export function parseVideo(id: string, answer: Answer): YouTubeVideo | null {
  const { videoDetails, captions } = answer;
  if (answer.playabilityStatus?.status !== 'OK' || !videoDetails?.title) return null;
  return {
    id,
    title: videoDetails.title,
    durationMs: (Number(videoDetails.lengthSeconds) || 0) * 1000,
    subtitles: (captions?.playerCaptionsTracklistRenderer?.captionTracks ?? []).flatMap(
      ({ baseUrl, languageCode, kind }) =>
        languageCode && isYouTubeUrl(baseUrl)
          ? [{ language: languageCode, automatic: kind === 'asr', url: baseUrl }]
          : []
    ),
  };
}

/** `iw` is the old code for Hebrew, which YouTube still uses. */
const CODES: Record<Language, RegExp> = { he: /^(?:iw|he)(?:-|$)/, en: /^en(?:-|$)/ };

/** Those written by a person come first. */
export function chooseSubtitles(subtitles: Subtitles[], language: Language): Subtitles | null {
  const fitting = subtitles.filter((track) => CODES[language].test(track.language));
  return fitting.find(({ automatic }) => !automatic) ?? fitting[0] ?? null;
}

/** YouTube only makes automatic subtitles in the language it hears. */
export function guessLanguage(subtitles: Subtitles[]): Language {
  const heard = subtitles.find(({ automatic }) => automatic);
  if (heard) return CODES.en.test(heard.language) ? 'en' : 'he';
  return !chooseSubtitles(subtitles, 'he') && chooseSubtitles(subtitles, 'en') ? 'en' : 'he';
}

type Cues = { events?: { tStartMs?: number; dDurationMs?: number; segs?: { utf8?: string }[] }[] };

export const parseSubtitles = ({ events = [] }: Cues): Segment[] =>
  joinSubtitles(
    events.flatMap(({ tStartMs, dDurationMs = 0, segs }) =>
      typeof tStartMs === 'number'
        ? [{ start: tStartMs, end: tStartMs + dDurationMs, text: (segs ?? []).map(({ utf8 }) => utf8 ?? '').join('') }]
        : []
    )
  );

async function ask(url: string, init?: RequestInit): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT);
  let response;
  try {
    response = await fetch(url, { ...init, signal: controller.signal });
    if (response.ok) return await response.json();
  } catch {
    // An answer that is no JSON is a change at YouTube. No answer is a problem of the connection.
    throw new YouTubeError(response ? 'unavailable' : 'offline');
  } finally {
    clearTimeout(timer);
  }
  console.warn('YouTube answered with status', response.status);
  throw new YouTubeError('unavailable');
}

export async function readYouTubeVideo(id: string): Promise<YouTubeVideo> {
  for (const client of CLIENTS) {
    const answer = await ask('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ context: { client: { ...client, hl: 'en' } }, videoId: id }),
    });
    const video = parseVideo(id, answer as Answer);
    if (video) return video;
    // Which video it was is left out of the log.
    const { status, reason } = (answer as Answer | null)?.playabilityStatus ?? {};
    console.warn('YouTube refused a video', client.clientName, status, reason);
    // That is YouTube's decision. Asking again as another app would be a way around it.
    if (status === 'LOGIN_REQUIRED') throw new YouTubeError('refused');
  }
  throw new YouTubeError('unavailable');
}

/** The title from the public service for showing links, which also works for a refused video. */
export async function readYouTubeTitle(id: string): Promise<string> {
  const link = encodeURIComponent(getYouTubeAddress(id));
  const answer = await ask(`https://www.youtube.com/oembed?format=json&url=${link}`);
  const title = (answer as { title?: unknown } | null)?.title;
  if (typeof title !== 'string' || title.trim() === '') throw new YouTubeError('unavailable');
  return title;
}

export async function readSubtitles({ url }: Subtitles): Promise<Segment[]> {
  const address = `${url.replace(/&fmt=[^&]*/g, '')}&fmt=json3`;
  return parseSubtitles((await ask(address)) as Cues);
}
