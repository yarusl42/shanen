import { readSubtitleFile, readSubtitleLink, SubtitleError } from '../find-text';
import { formatTime } from '../segments';
import { decodeSubtitles, parseSubtitleFile } from '../subtitles';

jest.mock('expo/fetch', () => ({ fetch: jest.fn() }));

const utf8 = (text: string) => new TextEncoder().encode(text);

describe('formats', () => {
  it('reads SRT, with markup, sounds, empty lines and no empty line before a number', () => {
    const srt =
      '1\n00:00:01,000 --> 00:00:02,500\n<i>שלום</i> {\\an8}לכולם.\n\n2\n00:00:03,000 --> 00:00:04,000\n[מוזיקה]\n\n' +
      '3\n00:00:05,000 --> 00:00:06,000\nשורה ראשונה\n\nשורה שנייה.\n4\n01:00:07,5 --> 01:00:08,000\nA &amp; B.\n';
    expect(parseSubtitleFile(srt)).toEqual({
      timed: true,
      segments: [
        { start: 1000, end: 2500, text: 'שלום לכולם.' },
        { start: 5000, end: 6000, text: 'שורה ראשונה שורה שנייה.' },
        { start: 3_607_500, end: 3_608_000, text: 'A & B.' },
      ],
    });
  });

  it('reads WebVTT without its notes and styles', () => {
    const vtt =
      'WEBVTT\nKind: captions\n\nSTYLE\n::cue { color: red }\n\nintro\n00:01.000 --> 00:02.000 align:start\n<v Dana>Hello.\n\nNOTE not said\n\n00:03.000 --> 00:04.000\nBye.';
    expect(parseSubtitleFile(vtt)?.segments.map(({ start, text }) => [start, text])).toEqual([[1000, 'Hello.'], [3000, 'Bye.']]);
  });

  it('does not repeat the lines of automatic WebVTT from YouTube', () => {
    const vtt =
      'WEBVTT\n\n00:00:00.000 --> 00:00:02.000\n \none<00:00:00.500><c> two</c>\n\n00:00:02.000 --> 00:00:02.010\none two\n \n\n' +
      '00:00:02.010 --> 00:00:04.000\none two\nthree<00:00:03.000><c> four</c>\n';
    expect(parseSubtitleFile(vtt)?.segments.map(({ text }) => text)).toEqual(['one two three four']);
  });

  it('reads a transcript copied from YouTube', () => {
    expect(parseSubtitleFile('0:05\nשלום לכולם.\n1:02:03\nלהתראות.\n')).toEqual({
      timed: true,
      segments: [{ start: 5000, end: 3_723_000, text: 'שלום לכולם.' }, { start: 3_723_000, end: 3_728_000, text: 'להתראות.' }],
    });
    expect(parseSubtitleFile('[0:01] a.\n[0:02] b.')?.segments.map(({ text }) => text)).toEqual(['a.', 'b.']);
  });

  it('reads plain text line by line, without times', () => {
    expect(parseSubtitleFile('שלום\n\nמה שלומך?\nהשעה 5:30 עכשיו')).toEqual({
      timed: false,
      segments: [{ start: 0, end: 1, text: 'שלום' }, { start: 1, end: 2, text: 'מה שלומך?' }, { start: 2, end: 3, text: 'השעה 5:30 עכשיו' }],
    });
  });

  it('refuses what is not subtitles', () => {
    expect(['<!DOCTYPE html><p>x', '{"a":1}', '[Script Info]\nx', '', ' \n--\n', 'WEBVTT\n'].map(parseSubtitleFile)).toEqual(Array(6).fill(null));
  });
});

describe('encodings', () => {
  it('reads UTF-8 and UTF-16', () => {
    expect(decodeSubtitles(utf8('\uFEFFשלום\r\nא'))).toBe('שלום\nא');
    expect(decodeSubtitles(new Uint8Array([0xff, 0xfe, 0xe9, 0x05, 0x41, 0x00]))).toBe('שA');
    expect(decodeSubtitles(new Uint8Array([0xfe, 0xff, 0x05, 0xe9, 0x00, 0x41]))).toBe('שA');
  });

  it('reads all of Windows-1255 like the standard says', () => {
    const bytes = Uint8Array.from({ length: 128 }, (_, index) => index + 0x80);
    const text = decodeSubtitles(bytes)!;
    expect(text).toHaveLength(128);
    const known = [...new TextDecoder('windows-1255').decode(bytes)];
    // Bytes without a meaning differ between decoders.
    known.forEach((letter, index) => {
      if (letter !== '\ufffd' && letter > '\u009f') expect([index + 0x80, text[index]]).toEqual([index + 0x80, letter]);
    });
    expect(decodeSubtitles(new Uint8Array([0xf9, 0xec, 0xe5, 0xed]))).toBe('שלום');
  });

  it('refuses files that are no text', () => expect(decodeSubtitles(new Uint8Array([1, 0, 2]))).toBeNull());
});

describe('from a link', () => {
  const answer = (body: string, type: string, status = 200) =>
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, { status, headers: { 'content-type': type } }));
  afterEach(() => jest.restoreAllMocks());

  it('reads the file, always encrypted', async () => {
    const fetched = answer('a\nb', 'text/plain');
    expect(await readSubtitleLink('http://a.org/x.txt')).toMatchObject({ model: 'file:untimed', segments: [{ text: 'a' }, { text: 'b' }] });
    expect(fetched.mock.calls[0][0]).toBe('https://a.org/x.txt');
  });

  it('explains why it cannot', async () => {
    answer('<html>', 'text/html; charset=utf-8');
    await expect(readSubtitleLink('https://a.org')).rejects.toThrow(/web page/);
    answer('', 'text/plain', 404);
    await expect(readSubtitleLink('https://a.org')).rejects.toThrow(/could not be reached/);
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('x'));
    await expect(readSubtitleLink('https://a.org')).rejects.toThrow(SubtitleError);
    expect(() => readSubtitleFile(utf8('{}'))).toThrow(/no subtitles/);
  });
});

it('formats times', () => {
  expect([0, 65_000, 3_723_999, -5].map(formatTime)).toEqual(['0:00', '1:05', '1:02:03', '0:00']);
});
