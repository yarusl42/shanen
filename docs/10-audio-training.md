# Stage 10 — Three independent audio training modes

**Prerequisites:** Stage 04 review engine, stage 05 recognition choice builder, stage 09 validated cached Hebrew TTS.
**Outcome:** Complete the seven specified training modes (assuming stage 08 phonetic writing completed too).

## New modes (stable identities, independent schedules)

- LISTENING_TRANSLATION: play Hebrew audio, user types English translation.
- AUDIO_DICTATION: play Hebrew audio, user types Hebrew spelling.
- LISTENING_RECOGNITION: play Hebrew audio, user chooses correct English translation from options.

Do not introduce additional directions or count one exercise as completion of another. Existing words start new for each added mode, independent of previous progress. Register notification toggles using stage 06 framework if present.

## Work

- Sound prompts show a replay button and no Hebrew spelling, phonetics, translation or example before answer. Use the exact cached pronunciation for prompt text. Optional auto-play on entry, replay, pause/stop and cleanup on next card; avoid overlapping sound. No live network dependency mid-session.
- Training setup reports eligible/audio-missing counts. Allow generation before starting when connected; when offline, exclude missing/stale audio and explain, leaving those cards due. No placeholder audio or hidden request during a timed exercise.
- LISTENING_TRANSLATION: type English; compare normalized accepted translations/synonyms (explicit saved variants). Case, whitespace and optionally punctuation insensitivity; don't auto-accept every fuzzy or AI translation. Allow explicit user override/accepted alternate with audit event.
- AUDIO_DICTATION: use shared Hebrew writing comparator from stage 08 if available; niqqud optional, preserve spelling differences. LISTENING_RECOGNITION: reuse stage 05 distractor logic and minimum-choice rules.
- Feedback shows correct Hebrew and English after answer; replay audio as needed. Common three-fail Skip, queue retry, first-attempt success, atomic review finalization and results. No automatic progress merely from playing audio.
- Use cached source/version snapshots to avoid changing audio mid-session. Per-mode settings replay/auto-play may be stored, not required for core grading.

## Acceptance tests

- All three audio modes work in airplane mode with cached files. New/missing asset is excluded transparently and still due.
- Correct each mode independently; verify only its review state advances. Wrong-then-correct and skip statistics match prior session rules.
- No pre-answer text leaks from prompt/UI/accessibility. Audio stops on transition; replay works.
- Listening recognition safe options in small dictionaries. Listening translation accepts explicitly saved equivalents but not arbitrary guesses.
- Verify registry now contains exactly seven modes: Flashcards HE→EN, Flashcards EN→HE, Text recognition, Phonetic writing, Listening translation, Audio dictation, Listening recognition.

## Implementation contract

- Work only on this milestone, starting from the prerequisite app state. Preserve all previously accepted behavior. Do not implement later milestones preemptively, introduce empty future screens, or replace established modules without justification.
- Inspect the repository and existing dependency versions first. Use TypeScript, the existing Expo/React Native project, SQLite/Drizzle and feature-local boundaries; add dependencies only when required. Use migrations for schema changes, not destructive resets.
- Hebrew and English only. Hebrew input and layout are RTL-aware; English is LTR. Keep original text and normalize separately for matching. Android is the target; develop from macOS. No backend, accounts, ads or subscriptions.
- Write tests alongside the change, run the repository's lint/typecheck/tests, and test the feature on Android (real device preferred). If native/device validation cannot run, state exactly what was not verified. Never claim a mocked integration is working on-device.
- Stop at the stated acceptance criteria. Report changed files, migration(s), commands/tests and results, known limitations, and how to exercise the milestone. Make one clean commit/checkpoint if working in Git; do not implement the next stage.
