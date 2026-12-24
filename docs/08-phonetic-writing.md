# Stage 08 — Phonetic writing training

**Prerequisites:** Stage 04 scheduler and stage 07 validated Latin Hebrew phonetics.
**Outcome:** Fourth independently scheduled mode: Latin phonetics shown; type the Hebrew spelling.

## Work

- Register PHONETIC_WRITING with its own state and notification toggle through the existing registry. Existing words with no valid phonetics are not eligible; allow generate/repair in vocabulary UI, and report unavailable count at training setup. Never show a blank or invented prompt.
- Present readable Latin phonetics (not Cyrillic); Hebrew answer input with proper direction and keyboard. No visible original Hebrew before submission. Optionally provide English meaning/context as a non-answer-revealing hint to disambiguate homophones; make hint behavior consistent and documented.
- Compare answer against the original Hebrew and any manually accepted Hebrew spelling variants. Unicode NFC, whitespace and optional niqqud/punctuation handling; normalize final/medial letters only if explicitly accepted spelling, not globally. Do not equate unrelated Hebrew spellings just because they sound identical. Do not make fuzzy match silently correct.
- Show target Hebrew and previous answer after submission. If a valid alternate spelling was entered, user may explicitly mark accepted/correct and save an accepted variant, with confirmation. Protect first-attempt record from retroactive changes except intentional grading correction recorded as event.
- Common queue, first-attempt stats, skip behavior, independent timer. Source phonetics edited between sessions affect new prompt snapshots, not an in-flight card.

## Acceptance tests

- Offline practice with generated phonetics, including mixed-direction punctuation and Hebrew with/without niqqud.
- Correct/incorrect answer normalization tested; different homophonic word rejected unless explicitly accepted.
- Unsupported/missing phonetics excluded and reported. HE_EN, EN_HE and TEXT_RECOGNITION remain unchanged after this mode completes.

## Implementation contract

- Work only on this milestone, starting from the prerequisite app state. Preserve all previously accepted behavior. Do not implement later milestones preemptively, introduce empty future screens, or replace established modules without justification.
- Inspect the repository and existing dependency versions first. Use TypeScript, the existing Expo/React Native project, SQLite/Drizzle and feature-local boundaries; add dependencies only when required. Use migrations for schema changes, not destructive resets.
- Hebrew and English only. Hebrew input and layout are RTL-aware; English is LTR. Keep original text and normalize separately for matching. Android is the target; develop from macOS. No backend, accounts, ads or subscriptions.
- Write tests alongside the change, run the repository's lint/typecheck/tests, and test the feature on Android (real device preferred). If native/device validation cannot run, state exactly what was not verified. Never claim a mocked integration is working on-device.
- Stop at the stated acceptance criteria. Report changed files, migration(s), commands/tests and results, known limitations, and how to exercise the milestone. Make one clean commit/checkpoint if working in Git; do not implement the next stage.
