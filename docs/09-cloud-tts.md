# Stage 09 — Google Cloud text-to-speech with permanent local audio

**Prerequisite:** Vocabulary CRUD and persistent filesystem available.
**Outcome:** Generate Hebrew pronunciation once using Google Cloud WaveNet; play offline thereafter. This is the only recurring network-dependent feature.

## Technical/security spike

Verify Google Cloud Speech synthesis API/current Hebrew WaveNet voices, supported authentication mechanism, limits, billing and quota. User accepts billing-enabled free allowance, not a guarantee of free usage above it. Keep service account keys out of the APK, repository and logs. For personal device, use supported user-provided restricted credentials where possible (secure storage, no hardcoded secret); if chosen auth requires a token broker, surface the tradeoff/ask before introducing a backend. Do not silently switch to Edge/Piper/native TTS or an unofficial API.

## Work

- TtsService: synthesize Hebrew text with selected fixed/default he-IL WaveNet voice (e.g. he-IL-Wavenet-A if currently available), optional speed settings only if needed, returns audio file. No separate local TTS fallback. Prefer MP3 or another supported compact format.
- Add pronunciation play/generate action for Hebrew vocabulary, optionally example Hebrew. If existing asset valid, play locally without internet or another billed request. Use expo-audio and persistent app documents directory (not cache). Store audio metadata/path scoped to content (text hash, language, voice, rate, format, source version); deduplicate equivalent generation requests.
- Explicit network request/queue when audio not available; if offline, queue pending item and display status, don't misrepresent it as playable. Retry when user reconnects/requests; do not continuously hammer API. Cache failures don't poison valid assets. Download/write atomically and verify file opens before marking ready.
- If Hebrew text/voice changes, mark audio stale; generate on request, retain existing file until safe cleanup. Manual phonetics changes do not automatically imply speech text change unless explicitly using it.
- Settings: credential configuration without plaintext display, voice selector if useful, character/request counters and user-controlled monthly generation limit. Clarify Google may bill over provider quota; local limit is protective, not provider-side guarantee.
- File storage cleanup only when no references remain. Error messages may not expose credentials. For missing audio offline, keep all text-based features available.

## Acceptance tests

- Real cloud generation of a single short Hebrew word; downloaded audio plays on Android. Airplane mode: play same asset repeatedly with zero new requests; restart app and replay.
- Offline new word -> pending/unavailable, not fake generated audio. Failed API call/retry/limit states clear and no duplicate charges from rapid taps.
- Source text/voice changes invalidate correct asset. Secrets neither bundled nor logged. Verify no plaintext credential in export/backup.
- No audio-training mode yet and no other speech provider.

## Implementation contract

- Work only on this milestone, starting from the prerequisite app state. Preserve all previously accepted behavior. Do not implement later milestones preemptively, introduce empty future screens, or replace established modules without justification.
- Inspect the repository and existing dependency versions first. Use TypeScript, the existing Expo/React Native project, SQLite/Drizzle and feature-local boundaries; add dependencies only when required. Use migrations for schema changes, not destructive resets.
- Hebrew and English only. Hebrew input and layout are RTL-aware; English is LTR. Keep original text and normalize separately for matching. Android is the target; develop from macOS. No backend, accounts, ads or subscriptions.
- Write tests alongside the change, run the repository's lint/typecheck/tests, and test the feature on Android (real device preferred). If native/device validation cannot run, state exactly what was not verified. Never claim a mocked integration is working on-device.
- Stop at the stated acceptance criteria. Report changed files, migration(s), commands/tests and results, known limitations, and how to exercise the milestone. Make one clean commit/checkpoint if working in Git; do not implement the next stage.
