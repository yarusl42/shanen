import { cleanLink, parsePage } from '../link';
import { readYouTubeText } from '../find-text';
import {
  chooseSubtitles,
  getYouTubeId,
  guessLanguage,
  parseSubtitles,
  parseVideo,
  readYouTubeTitle,
  readYouTubeVideo,
  type Subtitles,
} from '../youtube';

jest.mock('expo/fetch', () => ({ fetch: jest.fn() }));

const ID = 'arj7oStGLkU';
const track = (language: string, automatic = false): Subtitles => ({ language, automatic, url: `https://www.youtube.com/api/timedtext?lang=${language}` });

it.each([
  `https://www.youtube.com/watch?v=${ID}`, `https://m.youtube.com/watch?feature=x&v=${ID}&t=5s`, `https://youtu.be/${ID}?si=abc`,
  `http://youtube.com/shorts/${ID}`, `https://www.youtube.com/live/${ID}?x=1`, ` https://music.youtube.com/watch?v=${ID} `,
])('finds the video in %s', (link) => expect(getYouTubeId(link)).toBe(ID));

it.each([`https://youtube.com.evil.org/watch?v=${ID}`, 'https://www.youtube.com/watch?v=short', 'https://www.youtube.com/@channel', `https://example.com/${ID}`, ID])(
  'finds none in %s', (link) => expect(getYouTubeId(link)).toBeNull()
);

describe('an answer of YouTube', () => {
  const answer = {
    playabilityStatus: { status: 'OK' },
    videoDetails: { title: 'סרט', lengthSeconds: '90' },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: [
      { baseUrl: 'https://www.youtube.com/api/timedtext?v=1', languageCode: 'iw', kind: 'asr' },
      { baseUrl: 'https://evil.org/x', languageCode: 'he' },
    ] } },
  };
  it('gives the subtitles, only from its own servers', () => {
    expect(parseVideo(ID, answer)).toEqual({
      id: ID, title: 'סרט', durationMs: 90_000,
      subtitles: [{ language: 'iw', automatic: true, url: 'https://www.youtube.com/api/timedtext?v=1' }],
    });
  });
  it('is refused when the video cannot be watched', () => {
    expect(parseVideo(ID, { ...answer, playabilityStatus: { status: 'LOGIN_REQUIRED' } })).toBeNull();
    expect(parseVideo(ID, {})).toBeNull();
  });
});

it('prefers subtitles by a person, in the chosen language only', () => {
  const all = [track('en', true), track('en-GB'), track('iw', true), track('ru')];
  expect(chooseSubtitles(all, 'en')).toBe(all[1]);
  expect(chooseSubtitles(all, 'he')).toBe(all[2]);
  expect(chooseSubtitles([track('ru'), track('hy')], 'he')).toBeNull();
});

it('guesses the language from what YouTube heard', () => {
  expect(guessLanguage([track('iw'), track('en', true)])).toBe('en');
  expect(guessLanguage([track('en'), track('iw', true)])).toBe('he');
  expect(guessLanguage([track('en')])).toBe('en');
  expect(guessLanguage([])).toBe('he');
});

it('joins subtitles up to the end of a sentence, and leaves out sounds', () => {
  const event = (tStartMs: number, text: string, dDurationMs = 1000) => ({ tStartMs, dDurationMs, segs: [{ utf8: text }] });
  expect(
    parseSubtitles({ events: [
      { tStartMs: 0, dDurationMs: 99_999 }, event(0, '[מוזיקה]'), event(1000, 'שלום\nלכולם'), event(2000, '\n'), event(2000, 'מה שלומכם?'),
      event(3000, 'אחרי'), event(9000, 'הפסקה'), event(9000, 'x'.repeat(230)),
    ] })
  ).toEqual([
    { start: 1000, end: 3000, text: 'שלום לכולם מה שלומכם?' },
    { start: 3000, end: 4000, text: 'אחרי' },
    { start: 9000, end: 10_000, text: 'הפסקה' },
    { start: 9001, end: 10_000, text: 'x'.repeat(230) },
  ]);
  expect(parseSubtitles({})).toEqual([]);
});

it('reads what a page says about itself', () => {
  expect(parsePage('<title>Site</title><meta property="og:title" content="A &amp; B"><meta property="og:image" content="/a.jpg">', 'https://x.org/v/1')).toEqual({ title: 'A & B', image: 'https://x.org/a.jpg' });
  expect(parsePage('<title> Only\n this </title><meta name="twitter:image" content="http://x.org/a.jpg">', 'https://x.org')).toEqual({ title: 'Only this', image: null });
  expect(parsePage('', 'https://x.org')).toEqual({ title: null, image: null });
});

it('accepts links with and without their beginning', () => {
  expect(cleanLink(' example.com/a.mp4 ')).toBe('https://example.com/a.mp4');
  expect(cleanLink('http://example.com')).toBe('http://example.com');
  expect(['', 'hello', 'file:///a.b', 'javascript:a.b', 'a b.c'].map(cleanLink)).toEqual([null, null, null, null, null]);
});

describe('the text from YouTube', () => {
  const answers = (...bodies: unknown[]) =>
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify(bodies.shift())));
  const video = (tracks: object[]) => ({
    playabilityStatus: { status: 'OK' }, videoDetails: { title: 'a', lengthSeconds: '9' },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: tracks } },
  });
  const words = { events: [{ tStartMs: 5, dDurationMs: 10, segs: [{ utf8: 'שלום' }] }] };
  const baseUrl = 'https://www.youtube.com/api/t';
  afterEach(() => jest.restoreAllMocks());

  it('remembers whether YouTube generated it', async () => {
    const segments = [{ start: 5, end: 15, text: 'שלום' }];
    answers(video([{ baseUrl, languageCode: 'iw' }]), words);
    expect(await readYouTubeText(ID, 'he')).toEqual({ segments, model: 'youtube:iw' });
    answers(video([{ baseUrl, languageCode: 'iw', kind: 'asr' }]), words);
    expect(await readYouTubeText(ID, 'he')).toEqual({ segments, model: 'youtube:iw:automatic' });
  });
  it('explains why there is none', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    answers(video([{ baseUrl, languageCode: 'ru' }]));
    await expect(readYouTubeText(ID, 'he')).rejects.toThrow(/no Hebrew subtitles/);
    answers({ playabilityStatus: { status: 'LOGIN_REQUIRED' } });
    await expect(readYouTubeText(ID, 'he')).rejects.toThrow(/did not let the app/);
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Network request failed'));
    await expect(readYouTubeText(ID, 'he')).rejects.toThrow(/could not be reached/);
  });
});

describe('when YouTube wants someone to sign in', () => {
  const fetchMock = jest.fn();
  const reply = (body: object) => ({ ok: true, status: 200, json: async () => body });
  const original = globalThis.fetch;
  beforeEach(() => {
    globalThis.fetch = fetchMock.mockReset() as typeof fetch;
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    globalThis.fetch = original;
    jest.restoreAllMocks();
  });

  it('does not ask again as another app', async () => {
    fetchMock.mockResolvedValue(reply({ playabilityStatus: { status: 'LOGIN_REQUIRED' } }));
    await expect(readYouTubeVideo(ID)).rejects.toMatchObject({ problem: 'refused' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('still finds the title', async () => {
    fetchMock.mockResolvedValue(reply({ title: 'סרט' }));
    await expect(readYouTubeTitle(ID)).resolves.toBe('סרט');
  });
});
