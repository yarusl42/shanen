/** Google Cloud Text-to-Speech, https://cloud.google.com/text-to-speech/docs/reference/rest */
const ENDPOINT = 'https://texttospeech.googleapis.com/v1/text:synthesize';

const TIMEOUT = 20_000;

export type SynthesisProblem =
  /** No answer. The request may still have been counted by Google. */
  | 'network'
  | 'server'
  | 'invalid-key'
  /** The key is real, but may not use this service, or billing is off. */
  | 'denied'
  | 'quota'
  | 'rejected';

/** Has only a code, so that nothing from the request or the answer can end up in a log. */
export class SynthesisError extends Error {
  constructor(readonly problem: SynthesisProblem) {
    super(`Speech synthesis failed: ${problem}`);
  }
}

export type SynthesisRequest = { apiKey: string; text: string; voice: string };

async function getProblem(response: Response): Promise<SynthesisProblem> {
  if (response.status === 429) return 'quota';
  if (response.status >= 500) return 'server';
  if (response.status === 401 || response.status === 403) return 'denied';
  const body = await response.text().catch(() => '');
  return body.includes('API_KEY_INVALID') ? 'invalid-key' : 'rejected';
}

/** Returns an MP3 file as base64. */
export async function synthesize({ apiKey, text, voice }: SynthesisRequest): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT);
  try {
    let response: Response;
    try {
      response = await fetch(ENDPOINT, {
        method: 'POST',
        // In a header, since addresses are more likely to be logged.
        headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey },
        body: JSON.stringify({
          input: { text },
          voice: { languageCode: 'he-IL', name: voice },
          audioConfig: { audioEncoding: 'MP3' },
        }),
        signal: controller.signal,
      });
    } catch {
      throw new SynthesisError('network');
    }
    if (!response.ok) throw new SynthesisError(await getProblem(response));
    let audio: unknown;
    try {
      audio = ((await response.json()) as { audioContent?: unknown }).audioContent;
    } catch {
      throw new SynthesisError('network');
    }
    if (typeof audio !== 'string' || audio === '') throw new SynthesisError('rejected');
    return audio;
  } finally {
    clearTimeout(timer);
  }
}
