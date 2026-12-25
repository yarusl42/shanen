// Asks Google Cloud for one short Hebrew word, to check the key in .env. Google counts it as 4
// characters. The key is never printed. Usage, from the project folder:
//   node --env-file=.env scripts/check-speech.mjs [file.mp3]
import { writeFileSync } from 'node:fs';

const key = process.env.GOOGLE_TTS_API_KEY?.trim();
if (!key) {
  console.error('GOOGLE_TTS_API_KEY is not set in .env');
  process.exit(1);
}
if (!key.startsWith('AIza') || key.length !== 39) {
  console.warn('Note: this does not look like a usual Google API key ("AIza…", 39 characters).');
}

// The same request as src/features/speech/google.ts.
const response = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key },
  body: JSON.stringify({
    input: { text: 'שלום' },
    voice: { languageCode: 'he-IL', name: 'he-IL-Wavenet-A' },
    audioConfig: { audioEncoding: 'MP3' },
  }),
  signal: AbortSignal.timeout(20_000),
});
const body = await response.json();
if (!response.ok) {
  const reasons = (body.error?.details ?? []).map(({ reason }) => reason).filter(Boolean);
  console.error(`Google refused: ${response.status} ${body.error?.status ?? ''} ${reasons.join(' ')}`);
  process.exit(1);
}
const audio = Buffer.from(body.audioContent, 'base64');
console.log(`It works: received ${audio.length} bytes of MP3.`);
if (process.argv[2]) writeFileSync(process.argv[2], audio);
