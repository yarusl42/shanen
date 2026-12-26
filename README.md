# Hebrew–English learning app

A personal, offline Android app for collecting Hebrew/English vocabulary. It is built in stages; the plan is in [docs/README.md](docs/README.md). All stages are done, up to **17 — backup and release**. For installing, updating and signing see the [runbook](docs/runbook.md). It has several independent dictionaries, words with optional examples, transfer of a dictionary as a [JSON file](docs/dictionary-format.md), offline Hebrew–English translation, timed review with flashcards in both directions, multiple choice and [writing the Hebrew word](docs/phonetics.md#writing-exercise) from its pronunciation, optional local reminders when reviews are due, and [niqqud and Latin pronunciation](docs/phonetics.md) generated on the phone. Hebrew words can also be [spoken](docs/speech.md), with three listening exercises, and a language model on the phone can write [example sentences](docs/examples.md). There is a [reader](docs/reader.md) for TXT, Markdown, EPUB and PDF, [videos](docs/transcription.md) from YouTube, links and the phone can be read by their subtitles, and everything can be [backed up](docs/backup.md) to one file.

Everything is stored on the device in SQLite. There is no backend or account. Translation uses Google ML Kit on the device; the network is only needed once, to download its Hebrew model. The same goes for niqqud and pronunciation, which use the Phonikud model (308 MB), and for example sentences, which use DictaLM 3.0 (1.1 GB). Speech is made by Google Cloud with [your own API key](docs/speech.md#set-up-the-key), once for each text, and then plays offline.

## Develop

```bash
npm install         # downloads about 490 MB of llama.rn libraries the first time
npx expo start      # press "a" for Android
```

Expo Go runs everything except translation, niqqud, pronunciation, example sentences, PDFs, thumbnails of videos and backups, which need native code. It also keeps its own words, apart from those in the installed app. For those, install a development build once, and again after native changes:

```bash
npx expo run:android
```

Restart Metro after changing `babel.config.js` or `metro.config.js`.

## Check

```bash
npm test
npm run typecheck
npm run lint
```

## Build a standalone APK

Needs a JDK and the Android SDK. The APK contains the JavaScript bundle, so it runs without a development server or network.

```bash
npx expo prebuild --platform android   # again after changing app.json or native packages
cd android && ./gradlew app:assembleRelease -PreactNativeArchitectures=arm64-v8a
adb install -r app/build/outputs/apk/release/app-release.apk
```

Without [your own signing key](docs/runbook.md#your-own-signing-key) the release build is signed with the template's debug key, which anyone has. Installing with `-r` keeps the saved words; uninstalling the app deletes them.

## Layout

- `src/app/` — Expo Router screens: the Words and Training tabs, and the dialogs
- `src/features/dictionaries/` — switching, creating, renaming and deleting dictionaries
- `src/features/transfer/` — JSON file format, import preview, sharing and saving
- `src/features/translation/` — translation service, model download, and the button in the word dialog
- `src/features/phonetics/` — niqqud and pronunciation: model input and output, sound rules, service, model download and samples
- `src/features/examples/` — example sentences: prompt and checks, service, model download and samples
- `src/features/speech/` — Google Cloud speech: requests, saved recordings, playback and settings
- `src/features/training/` — review scheduler, session queue, exercises and summary
- `src/features/reminders/` — planning, scheduling and settings of local review reminders
- `src/features/reader/` — import and reading of TXT, Markdown, EPUB and PDF
- `src/features/media/` — videos and recordings: links, files, YouTube, and their subtitles
- `src/features/backup/` — backup and restore of everything; `src/db/swap.ts` exchanges the data
- `src/features/open/` — files opened from other apps
- `modules/app-support/` — Android native module for the speech key, volume keys and opening other apps
- `modules/media-audio/` — Android native module that takes thumbnails of videos
- `modules/backup-archive/` — Android native module that writes and reads backup files
- `plugins/` — signs release builds with your own key
- `modules/mlkit-translation/` — Android native module around ML Kit
- `modules/hebrew-phonetics/` — Android native module that downloads the Phonikud model and runs it with ONNX Runtime
- `modules/example-model/` — Android native module that downloads the language model
- `src/features/vocabulary/` — UI, repository, text normalization, duplicate rules and their tests
- `src/db/` — Drizzle schema, migrations and seed

After changing `src/db/schema.ts`, run `npm run db:generate -- --name <what-changed>` and commit the new migration. Never edit a migration that has already been released.
