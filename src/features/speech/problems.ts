import type { SpeechProblem } from './service';

export const PROBLEMS: Record<SpeechProblem, string> = {
  offline: 'You are offline. The recording will be made when you are online again.',
  network: 'The speech service did not answer. The app will try again later.',
  server: 'The speech service has a problem. The app will try again later.',
  'no-key': 'This build of the app has no Google key. Put it in .env and build the app again.',
  'invalid-key': 'Google does not know the API key of this build. Correct it in .env and build the app again.',
  denied:
    'Google refused the API key. Check that the Text-to-Speech API and billing are on, and that the key may use this API.',
  quota: 'Your Google Cloud quota is used up. Try again later.',
  limit: 'Your monthly limit in this app is reached. You can change it under Dictionaries, Speech.',
  rejected: 'Google cannot make a recording of this text.',
  unusable: 'The recording could not be saved or opened. Try again.',
};
