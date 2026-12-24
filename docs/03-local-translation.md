# Stage 03 — Offline Google ML Kit translation

**Prerequisite:** Stage 01 dictionaries and manual add UI exist; stage 02 may remain unchanged.
**Outcome:** Hebrew ↔ English translation through Google's on-device translation models; no cloud translation.

## Integration spike

Use Google ML Kit Translation Android SDK (Hebrew and English). Verify the current maintained React Native binding or write a minimal Expo Kotlin native module; do not assume Expo Go supports it. Build a development client and verify one real Hebrew→English and English→Hebrew request on Android, including airplane mode after model download. If compatibility fails, report the blocker rather than substitute a cloud service.

## Work

- Define TranslationService interface: translate(text, sourceLanguage, targetLanguage), model availability/download status and cancellation/error handling.
- Restrict supported languages to he and en. Download required models on demand or via settings, visibly reporting progress/status. Support a Wi-Fi-only preference; allow the user to initiate download manually. If models aren't installed while offline, make it clear that manual entry is still available.
- Add a Translate icon adjacent to the opposite-language input in Add/Edit dialog. Use the Hebrew field as source to fill English, or the English field to fill Hebrew. When both filled, never overwrite existing user text without confirmation. Suggested result remains editable in the exact same translation field.
- If an example is provided, allow translating its missing opposite-language example field through the same service, without overwriting manually entered content.
- Debounce repeated actions or guard concurrent requests. Do not retranslate on every keystroke. Cache optional results by normalized source, language pair and model/version only when it is safe; don't overwrite saved strings automatically.
- Handle ambiguous isolated words by allowing manual editing or example context; no guarantee that every translation is correct.

## Out of scope

Example generation (later), Google Cloud Translation, service account credentials, AI-generated phonetics, TTS, reader or training.

## Acceptance tests

- Translate both directions from real native SDK; result appears inside the editable target input and persists after save.
- Download model once, disable network and translate a fresh word not previously cached.
- Repeated taps don't produce duplicate writes; unavailable model or error leaves user input intact.
- Manual add/search remains fully usable without model download.
- Unit-test service states with fakes, and report actual native device validation separately.

## Implementation contract

- Work only on this milestone, starting from the prerequisite app state. Preserve all previously accepted behavior. Do not implement later milestones preemptively, introduce empty future screens, or replace established modules without justification.
- Inspect the repository and existing dependency versions first. Use TypeScript, the existing Expo/React Native project, SQLite/Drizzle and feature-local boundaries; add dependencies only when required. Use migrations for schema changes, not destructive resets.
- Hebrew and English only. Hebrew input and layout are RTL-aware; English is LTR. Keep original text and normalize separately for matching. Android is the target; develop from macOS. No backend, accounts, ads or subscriptions.
- Write tests alongside the change, run the repository's lint/typecheck/tests, and test the feature on Android (real device preferred). If native/device validation cannot run, state exactly what was not verified. Never claim a mocked integration is working on-device.
- Stop at the stated acceptance criteria. Report changed files, migration(s), commands/tests and results, known limitations, and how to exercise the milestone. Make one clean commit/checkpoint if working in Git; do not implement the next stage.
