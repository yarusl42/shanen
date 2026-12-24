# Stage 05 — Text recognition training

**Prerequisite:** Stage 04 scheduler, session engine and two flashcard modes.
**Outcome:** Third independently scheduled mode: Hebrew prompt → choose correct English translation.

## Work

- Register TEXT_RECOGNITION, with its own review-state key and settings/summary labels. Do not change existing flashcard states.
- Display Hebrew word/sentence only (no phonetics, example, audio or translation before answer). Present up to four English answer choices: one correct, others plausible distractors from selected dictionaries. Randomize positions each presentation.
- Ensure normalized choice labels are distinct. Exclude known accepted translations of same Hebrew entry/other identical Hebrew forms. Never mark a known valid answer as incorrect. If there are fewer than three safe distractors, show 2–3 choices; if no safe distractor exists, mark this mode unavailable for those words and explain (never fabricate wrong labels).
- Snapshot options during an active attempt; on correctness use the answer choice ID, not index. Show feedback and answer after submission, then use common queue/retry/skip logic.
- No separate timer implementation. Existing entries start new for this mode; stats and mastery detail update only from this mode.

## Acceptance tests

- At least four entries: exactly one answer is correct, choices shuffled, no duplicate translations.
- Tiny dictionary/homographs: degraded number of options or unavailable state is clear and fair.
- Wrong then correct: first-attempt failure; shared skip rules and scheduling apply. Flashcard states unchanged.
- Multi-dictionary distractors use only selected dictionaries and no cross-dictionary writes. Run session offline.

## Implementation contract

- Work only on this milestone, starting from the prerequisite app state. Preserve all previously accepted behavior. Do not implement later milestones preemptively, introduce empty future screens, or replace established modules without justification.
- Inspect the repository and existing dependency versions first. Use TypeScript, the existing Expo/React Native project, SQLite/Drizzle and feature-local boundaries; add dependencies only when required. Use migrations for schema changes, not destructive resets.
- Hebrew and English only. Hebrew input and layout are RTL-aware; English is LTR. Keep original text and normalize separately for matching. Android is the target; develop from macOS. No backend, accounts, ads or subscriptions.
- Write tests alongside the change, run the repository's lint/typecheck/tests, and test the feature on Android (real device preferred). If native/device validation cannot run, state exactly what was not verified. Never claim a mocked integration is working on-device.
- Stop at the stated acceptance criteria. Report changed files, migration(s), commands/tests and results, known limitations, and how to exercise the milestone. Make one clean commit/checkpoint if working in Git; do not implement the next stage.
