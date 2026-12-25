import { synthesize, SynthesisError } from '../google';

const request = { apiKey: 'secret', text: 'שלום', voice: 'he-IL-Wavenet-A' };

const respond = (status: number, body: unknown) => {
  const mock = jest.fn(async (_url: string, _options: RequestInit) => ({
    ok: status < 400,
    status,
    text: async () => JSON.stringify(body),
    json: async () => body,
  }));
  globalThis.fetch = mock as unknown as typeof fetch;
  return mock;
};

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

it('asks for an MP3 and sends the key only in a header', async () => {
  const mock = respond(200, { audioContent: 'AAAA' });
  expect(await synthesize(request)).toBe('AAAA');
  const [url, options] = mock.mock.calls[0];
  expect(url).toBe('https://texttospeech.googleapis.com/v1/text:synthesize');
  expect(options.headers).toMatchObject({ 'X-Goog-Api-Key': 'secret' });
  expect(JSON.parse(options.body as string)).toEqual({
    input: { text: 'שלום' },
    voice: { languageCode: 'he-IL', name: 'he-IL-Wavenet-A' },
    audioConfig: { audioEncoding: 'MP3' },
  });
});

it.each([
  [400, { error: { details: [{ reason: 'API_KEY_INVALID' }] } }, 'invalid-key'],
  [400, { error: {} }, 'rejected'],
  [403, {}, 'denied'],
  [429, {}, 'quota'],
  [503, {}, 'server'],
  [200, {}, 'rejected'],
])('turns answer %i into a problem without details', async (status, body, problem) => {
  respond(status, body);
  const error = await synthesize(request).catch((reason: unknown) => reason);
  expect(error).toBeInstanceOf(SynthesisError);
  expect(error).toMatchObject({ problem, message: `Speech synthesis failed: ${problem}` });
});

it('reports a lost connection', async () => {
  globalThis.fetch = (async () => {
    throw new Error('secret');
  }) as unknown as typeof fetch;
  const error = (await synthesize(request).catch((reason: unknown) => reason)) as Error;
  expect(error).toMatchObject({ problem: 'network' });
  expect(error.message).not.toContain('secret');
});
