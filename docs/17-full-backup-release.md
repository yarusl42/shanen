# Stage 17 — Full local backup, recovery and release hardening

**Prerequisite:** Any accepted cumulative version of the app; for complete product coverage, all desired capabilities 00–16 enabled.
**Outcome:** User owns their data, can migrate to another Android installation, and has a reliable standalone app. This stage changes no learning behavior.

## Full backup (different from dictionary export)

- Provide Settings backup/export and restore/import via Android document picker/share. Versioned local archive with manifest/checksums, SQLite logical records or safely checkpointed DB snapshot, dictionaries, vocabulary/accepted variants/example/phonetic/niqqud data, settings, seven per-mode review states, histories/sessions, original referenced documents/media and audio assets, reader/transcript annotations/progress. Include only actual existing features/data.
- Do not include Google credentials/tokens, downloaded ML weights, temp/cached intermediates or secrets/logs. Explain which models must be redownloaded and credential must be re-entered. Include media/audio optional toggle only if explicit missing-reference policy; default full user-data backup. Large archives streamed/bounded; show size/progress/cancel.
- Restore is full-replacement by default (no confusing merge): validate format/version before mutation, preview counts/size, confirm destruction and offer pre-restore backup. Restore into temporary staging, validate paths/checksums and DB relationships, migrate as needed, then atomically swap safely. Preserve original until successful. Reject malicious archives/path traversal, unknown unsupported versions or corrupted checksum. No partial silent restoration.
- After restore, check file references, model availability, secure credential status and reminder reschedule. No user data upload or sign-up.
- Dictionary-level content import/export from stage 02 remains distinct and scoped.

## Release quality

- Review security: no credentials embedded/logged/backup; validate local file imports and WebView message schemas; no unexpected network calls (only Google model downloads / specified TTS when requested, plus explicitly installed weights).
- Performance: large vocabulary search indexes, transactional writes, virtualized lists, long reader docs, audio file orphan cleanup, model unload, limited concurrent inference. Ensure low storage/user cancellation handled.
- Android release builds locally on macOS (Expo prebuild/development client then tested standalone APK, Android SDK/JDK/NDK compatible). Use documented reproducible signing/update strategy; keep signing keys private and backup separately. No Google Play account needed.
- Test battery/notification behavior, RTL and small screen/keyboard accessibility, offline startup, cached speech, schema upgrades from MVP and interrupted session recovery. Confirm no future/demo screens and no disabled placeholder core features.
- Write concise user and agent runbook: install/update, model downloads and credentials, offline limits, backup/restore, debug commands, known model limitations. Explicitly label device validation actually performed.

## Acceptance tests

1. Populate multi-dictionary app with examples, per-mode reviews, reader annotations and cached audio/media; backup and restore on clean install. Values, IDs, histories, files, references and due dates match; credential excluded and model unavailable states correct.
2. Invalid/corrupt backup leaves current app unchanged. Cancellation midway preserves old data. Verify no model binaries/keys embedded in archive.
3. End-to-end offline demo: add/search/manual edit, installed ML Kit translation, phonetics, local example generation, cached audio seven-mode training, notifications, reader import/selection/save/niqqud/translation, local transcription (if respective stages implemented).
4. Build standalone release APK and verify it runs without Metro. Run device regression and report remaining issues.

## Implementation contract

- Work only on this milestone, starting from the prerequisite app state. Preserve all previously accepted behavior. Do not implement later milestones preemptively, introduce empty future screens, or replace established modules without justification.
- Inspect the repository and existing dependency versions first. Use TypeScript, the existing Expo/React Native project, SQLite/Drizzle and feature-local boundaries; add dependencies only when required. Use migrations for schema changes, not destructive resets.
- Hebrew and English only. Hebrew input and layout are RTL-aware; English is LTR. Keep original text and normalize separately for matching. Android is the target; develop from macOS. No backend, accounts, ads or subscriptions.
- Write tests alongside the change, run the repository's lint/typecheck/tests, and test the feature on Android (real device preferred). If native/device validation cannot run, state exactly what was not verified. Never claim a mocked integration is working on-device.
- Stop at the stated acceptance criteria. Report changed files, migration(s), commands/tests and results, known limitations, and how to exercise the milestone. Make one clean commit/checkpoint if working in Git; do not implement the next stage.
