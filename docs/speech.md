# Speech

Google Cloud Text-to-Speech makes a recording of a Hebrew text once, when the user asks for it. After that the recording plays from the phone. The code is in `src/features/speech/`.

## Set up the key

1. In the [Google Cloud console](https://console.cloud.google.com/), choose a project with billing and enable the **Cloud Text-to-Speech API**.
2. Under *APIs & Services → Credentials*, create an **API key** and restrict it to the Cloud Text-to-Speech API. Do not create a service account key; the app never needs one.
3. Set a quota for the API and a budget alert.
4. Put the key in `.env` in the root of the project, which git ignores, and [build the app](runbook.md) again:

   ```
   GOOGLE_TTS_API_KEY=your-key
   ```

To try the key without the app, run the check. It asks for one word of 4 characters:

```bash
node --env-file=.env scripts/check-speech.mjs
```

A new key needs a new build. The app never asks for a key.

## Where the key is

**The key is a part of the APK, and whoever has the APK can take it out.** So restrict it to the Text-to-Speech API, set a quota, and do not give the APK to others. If it got out, delete the key at Google and make another.

- `modules/app-support/android/build.gradle` reads `.env` during the build. The key is not in the JavaScript, the database, backups or logs. Do not rename the variable to `EXPO_PUBLIC_…`: Expo would copy it into the JavaScript too.
- It is sent only to `texttospeech.googleapis.com`, in a header. Errors carry a code and nothing from the request or the answer.
- Google can restrict a key to an Android app, but that check only reads two headers that anyone can copy. The app does not send them.

## Requests

| | |
|---|---|
| Endpoint | `POST https://texttospeech.googleapis.com/v1/text:synthesize` |
| Voices | `he-IL-Wavenet-A` (default) to `-D` |
| Format | MP3, normal speed |
| Price in December 2026 | 4 million WaveNet characters a month free, then US$4 per million |

- Requests go out one at a time, and only for text without a recording. Repeated taps join the running request.
- Offline, without an answer, or when Google has a fault, the request waits and is tried again when the phone is online: at most once a minute, stopping at the first problem. Other problems wait for the user.
- A request without an answer counts towards the monthly limit, because Google may have charged for it. A refused one does not.
- The limit, 50,000 characters unless changed, covers only what this app sent from this phone. It is no replacement for a quota at Google.

## Recordings

- They are in `speech/` in the app's documents directory, which Android does not clear like a cache. A file is written under a temporary name, opened once, and only then recorded in `audio_asset`.
- A recording belongs to its exact text, including niqqud, and its voice. Words written the same share it. Changing the text or voice means another recording; changing the pronunciation field does not.
- Recordings are kept for good, also after a word is deleted or the voice is changed, since every new one can cost money. At launch the app only removes unfinished files.

## Listening exercises

Three modes play a word: write its English, write its Hebrew, or choose its English. They never use the network. Words without a recording in the current voice are left out and stay due; the Training tab counts them and can make the recordings.

A written translation is right when each meaning in it is saved: in the word's own translation (`(to) run; a jog` has two), in that of another word with the same Hebrew text, or as an answer accepted earlier. Case, punctuation, and a leading *to*, *a*, *an* or *the* do not count. Synonyms that are not saved are wrong until the user accepts them.
