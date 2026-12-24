# Hebrew–English learning app

A personal, offline Android app for collecting Hebrew/English vocabulary. It is built in stages; the plan is in [docs/README.md](docs/README.md). Current stage: **06 — review reminders**. It has several independent dictionaries, words with optional examples, transfer of a dictionary as a [JSON file](docs/dictionary-format.md), offline Hebrew–English translation, and timed review with flashcards in both directions and multiple choice, and optional local reminders when reviews are due.

Everything is stored on the device in SQLite. There is no backend, account or API key. Translation uses Google ML Kit on the device; the network is only needed once, to download its Hebrew model.

## Develop

```bash
npm install
npx expo start      # press "a" for Android
```

Expo Go runs everything except translation, which needs native code from `modules/mlkit-translation`. For that, install a development build once, and again after native changes:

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
- `src/features/training/` — review scheduler, session queue, exercises and summary
- `src/features/reminders/` — planning, scheduling and settings of local review reminders
- `modules/mlkit-translation/` — Android native module around ML Kit
- `src/features/vocabulary/` — UI, repository, text normalization, duplicate rules and their tests
- `src/db/` — Drizzle schema, migrations and seed

After changing `src/db/schema.ts`, run `npm run db:generate -- --name <what-changed>` and commit the new migration. Never edit a migration that has already been released.
