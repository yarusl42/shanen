# Hebrew–English learning app

A personal, offline Android app for collecting Hebrew/English vocabulary. It is built in stages; the plan is in [docs/README.md](docs/README.md). Current stage: **10 — audio training**. It has several independent dictionaries, words with optional examples, transfer of a dictionary as a [JSON file](docs/dictionary-format.md), offline Hebrew–English translation, timed review with flashcards in both directions, multiple choice and [writing the Hebrew word](docs/phonetics.md#writing-exercise) from its pronunciation, optional local reminders when reviews are due, and [niqqud and Latin pronunciation](docs/phonetics.md) generated on the phone. Hebrew words can also be [spoken](docs/speech.md), with three listening exercises.

Everything is stored on the device in SQLite. There is no backend or account. Translation uses Google ML Kit on the device; the network is only needed once, to download its Hebrew model. The same goes for niqqud and pronunciation, which use the Phonikud model (308 MB). Speech is made by Google Cloud with [your own API key](docs/speech.md#set-up-the-key), once for each text, and then plays offline.

## Develop

```bash
npm install
npx expo start      # press "a" for Android
```

Expo Go runs everything except translation, niqqud and pronunciation, which need native code from `modules/`. For those, install a development build once, and again after native changes:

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

The release build is signed with the template's debug key. That is fine for personal use, but not for a store. Installing with `-r` keeps the saved words; uninstalling the app deletes them.

## Layout

- `src/app/` — Expo Router screens: the Words and Training tabs, and the dialogs
- `src/features/dictionaries/` — switching, creating, renaming and deleting dictionaries
- `src/features/transfer/` — JSON file format, import preview, sharing and saving
- `src/features/translation/` — translation service, model download, and the button in the word dialog
- `src/features/phonetics/` — niqqud and pronunciation: model input and output, sound rules, service, model download and samples
- `src/features/speech/` — Google Cloud speech: requests, saved recordings, playback and settings
- `src/features/training/` — review scheduler, session queue, exercises and summary
- `src/features/reminders/` — planning, scheduling and settings of local review reminders
- `modules/mlkit-translation/` — Android native module around ML Kit
- `modules/hebrew-phonetics/` — Android native module that downloads the Phonikud model and runs it with ONNX Runtime
- `src/features/vocabulary/` — UI, repository, text normalization, duplicate rules and their tests
- `src/db/` — Drizzle schema, migrations and seed

After changing `src/db/schema.ts`, run `npm run db:generate -- --name <what-changed>` and commit the new migration. Never edit a migration that has already been released.
