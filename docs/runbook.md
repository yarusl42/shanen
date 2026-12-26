# Runbook

For whoever uses, installs or changes the app. Details: [words file](dictionary-format.md), [niqqud and pronunciation](phonetics.md), [speech](speech.md), [examples](examples.md), [reader](reader.md), [transcripts](transcription.md), [backup](backup.md).

## Set up a phone

1. [Build](#build-and-sign) the APK and install it: `adb install -r app-release.apk`.
2. Under *Dictionaries*, download what you want to use. Each needs a connection once, and works offline afterwards.

| | Download | Works without it |
|---|---:|---|
| Offline translation (Google ML Kit) | about 30 MB | everything else |
| Niqqud and pronunciation (Phonikud) | 308 MB | everything else; you can type both yourself |
| Example sentences (DictaLM 3.0) | 1.1 GB | everything else; you can type them yourself |
| Scanned PDFs (Tesseract), offered during import | 19 MB | PDFs with text |
| Speech (Google Cloud) | your own [key](speech.md#set-up-the-key) in the build | recordings made earlier |

Speech is the only thing that needs a connection again, once for each new text.

## Update

Install the new APK over the old one with `adb install -r`. The data stays, and the database is brought up to date at the first start. Make a backup first. **Uninstalling deletes everything.**

An older APK cannot be installed over a newer one, and an older app refuses a newer backup.

## Build and sign

Needs Node, a JDK (17) and the Android SDK with NDK. No Google Play account.

```bash
npm ci
```
```bash
npx expo prebuild --platform android
```
```bash
cd android && ./gradlew app:assembleRelease -PreactNativeArchitectures=arm64-v8a
```

`android/` is generated; change `app.json` or `plugins/` instead. For every update raise `version`, and add an `android.versionCode` that grows.

### Your own signing key

Android only installs an update that is signed with the same key as the app. Without a key of your own, the build uses the debug key from the React Native template. Anyone has that key, so anyone could make an "update" that reads your data if you installed it.

1. Create a key. It asks for a password; keep it in your password manager.

   ```bash
   keytool -genkeypair -v -keystore ~/learning-app.jks -alias learning-app -keyalg RSA -keysize 4096 -validity 20000
   ```

2. Add these lines to `~/.gradle/gradle.properties`, which is outside of the project:

   ```
   LEARNING_APP_STORE_FILE=/Users/you/learning-app.jks
   LEARNING_APP_STORE_PASSWORD=…
   LEARNING_APP_KEY_ALIAS=learning-app
   LEARNING_APP_KEY_PASSWORD=…
   ```

3. Run `prebuild` and the build again. `plugins/with-release-signing.js` uses the key when these lines are there.
4. Copy the `.jks` file to a second safe place, not in this repository and not on the phone. Without it you can never update the installed app again, only uninstall it.

**Changing the key of an app that is already installed:** make a backup in the app and copy it off the phone, uninstall the app, install the new one, restore the backup, and set up the models again.

## Limits

- **Reminders** are planned by Android and may come late, above all with battery saving on. After a forced stop they come back when the app is opened.
- **Downloads** run while the app is open. They continue where they were when you start them again.
- **Memory:** example sentences need about 2 GB while they are written.
- **Quality:** niqqud, translations and examples are made by models and contain mistakes. Everything can be corrected by hand.
- There is no sync between phones. A backup is the way to move.

## When something is wrong

```bash
adb logcat -s ReactNativeJS:V AndroidRuntime:E
```

The app does not log words, texts or keys. "Could not open your vocabulary" at the start means the database did not open: do not uninstall; save a log first.

| | |
|---|---|
| A feature says it is not available in this build | It is Expo Go or an old development build. Build again. |
| Not enough storage | Models can be deleted on the same screens, texts in their library. |
| A backup is refused | The message says why. Nothing was changed. |

## What was tested on a device

On 25 December 2026, with the release APK on an **Android emulator** (arm64, 4 GB, on an M1 Mac), not on a real phone:

- Update from stage 11 with its words; start without a connection.
- In the text of a video: saving a word, niqqud, translation, correction.
- Backup and restore on a clean install: every row and file the same. 946 MB with about 130 MB of memory. Cancelled, killed, without storage, and with seven kinds of damaged or foreign files.

- On 26 December 2026: pages by swipe and volume keys, the page bar, colors of saved words, Markdown, opening a book and a dictionary from the Files app, adding videos from the phone and a refused one from YouTube, attaching subtitles from files (SRT in Windows-1255, a copied transcript), editing the origin, opening videos in other apps, the loading screen, one recording from Google and playing it offline.

**Not tested:** a real phone (speed, heat, battery, late reminders), TalkBack, small screens, spoken words in a restored backup, subtitles from a link to a file, subtitles from YouTube inside the app (YouTube refused the emulator every time), reminders planned again after a restore, a signing key of your own. Interrupting the exchange of the data itself is covered by tests only, at every step.

## For agents

- Read `AGENTS.md`, then the document of the feature. `docs/README.md` holds the plan and what must stay true.
- Check with `npm test`, `npm run typecheck` and `npm run lint`. Tests use fakes for native modules: they say nothing about models, decoding or ZIP files on a phone.
- A schema change needs a new migration (`npm run db:generate -- --name …`), never a change to an old one. Backups from older versions depend on them.
- Never print or commit keys. The speech key in `.env` becomes a part of the APK, so do not give the APK to others; see [speech](speech.md#where-the-key-is).
