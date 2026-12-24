# Stage 04 — Timed review engine and two flashcard modes

**Prerequisite:** Stage 01 dictionary and vocabulary CRUD.
**Outcome:** The core learning product. A standalone Training section, timed spaced repetition and two distinct self-assessed flashcard modes. No external model needed.

## Non-negotiable review rules

- Each (vocabularyId, trainingMode) has independent progress; Hebrew→English and English→Hebrew are distinct modes, never a direction flag sharing review state.
- Configurable default interval ladder (elapsed time): **1 hour, 1 day, 3 days, 7 days, 14 days, 30 days, 60 days, 90 days, 180 days**. These are practical starting values, not an empirically guaranteed optimum; use a fixed schedule, no FSRS required. Max interval cap 180 days. No separate Easy/Hard/Good ratings.
- New/unreviewed card is due immediately; stage 0. First-attempt correct advances to next stage and schedules from review finalization. At stage 9, stay at 180 days. A first failed attempt is permanently a failed first attempt for that session item. If eventually correct after retries, schedule at stage 2 (1 day) by default; this is a proposed reset policy. If skipped after failures, leave it due (reset stage 0) for a later session, not in current queue. Overdue cards wait for review; do not advance simply because time passed.
- Later mode additions register a new identity and start unreviewed for existing words. Do not infer advancement from other modes. Deleting a word removes its review state/history intentionally via FK.

## Training setup

Standalone Training navigation item; choose one or more dictionaries, exactly one active training mode, scope (Due, New, Due + New, All), session size 10/20/30/50/All or a custom positive limit, optional max new items, shuffle, prioritize overdue. Snapshot eligible items when session starts.
- Due default: previously reviewed cards due now (exclude new unless requested); New: no completed review for this mode; Due+New combines both. All may include non-due cards for deliberate practice; define practice outside the scheduled window as not advancing/resetting the timed schedule, to prevent accelerated stages. Still record practice stats separately.
- A word in different dictionaries remains separate by ID. Avoid duplicate entries in the same session. Empty scope shows no eligible cards, not an empty exercise.
- Modes: FLASHCARD_HE_EN (Hebrew front, English back) and FLASHCARD_EN_HE (English front, Hebrew back). Reveal answer first; then Correct or Incorrect self-assessment. No auto-grading these modes. Keep Hebrew/English direction correct; optional example on revealed side is okay, no required audio.

## Queue and session results

- Persist session snapshot and per-item state; resume interrupted sessions without resetting first-attempt tracking. Session attempts are immutable. Set firstOutcome on first submission; disable double-submit.
- Correct => remove item, finalize once; incorrect => show answer, count failed attempt, then requeue after 2–5 other items if available. If queue is short, permit delayed/repeated presentation. Skip button available only after third failed attempt; it remains available on further attempts. No silent auto-skip.
- A card answered correctly after retries contributes to completion, never to first-attempt success. Skipped contributes to failure and not completion. End session when all items completed/skipped. If ending early, unattempted items are excluded from success denominator but reported as unfinished.
- Summary: unique planned/attempted, first-attempt correct, eventually correct, skipped, unfinished, attempts, duration, success rate = first-attempt correct / unique attempted, completion rate = completed correct / planned. A zero denominator is N/A.
- Vocabulary list shows actual mastery from available enabled modes (e.g. average stage as informational bar), and next due date for selected/earliest mode, with detailed per-mode progress on entry detail. Never use aggregated mastery for scheduling.

## Storage and logic

- trainingMode registry: stable string identifier, label, exercise renderer, prerequisites. For now register two flashcard modes only.
- reviewState unique(vocabularyId, mode), stage 0–9, nextReviewAt, lastReviewedAt. Unreviewed can be represented lazily; absence == stage 0 due now.
- session, sessionItem unique(sessionId, vocabularyId, mode), attempt event, reviewEvent (with old/new stage and scheduled/practice classification); store UTC timestamps, use injected clock for tests. Atomic finalize + stage update + event write. Scheduler pure deterministic function independent of React.
- Settings persist interval ladder; validate ascending positive durations, cap 180 days. Proposed policy: changes affect future scheduling, existing due dates remain unchanged unless explicitly reset. Expose policy transparently.

## Acceptance tests (use fake clock)

- First correct schedules +1h, later first correct +1d; stage 9 caps at +180d. Overdue after restart still due. Changing ladder does not rewrite existing dates silently.
- HE_EN review does not mutate EN_HE (even same word/dictionary). Multi-dictionary selection includes only selected IDs.
- Incorrect, incorrect, correct => first-attempt failure, completed once, 1-day schedule; skip appears after 3 failed attempts, skipped remains eligible later.
- Example session: 22 first-correct, 6 retry-correct, 2 skipped => 22/30 = 73.33% success, 28/30 completed. Cancel/resume retains counts.
- Due-only excludes new and future; all-scope early practice cannot advance timer. No duplicate submission if rapid taps.
- No API, audio, translation, notifications or reader dependency. Exercise real Android session offline.

## Implementation contract

- Work only on this milestone, starting from the prerequisite app state. Preserve all previously accepted behavior. Do not implement later milestones preemptively, introduce empty future screens, or replace established modules without justification.
- Inspect the repository and existing dependency versions first. Use TypeScript, the existing Expo/React Native project, SQLite/Drizzle and feature-local boundaries; add dependencies only when required. Use migrations for schema changes, not destructive resets.
- Hebrew and English only. Hebrew input and layout are RTL-aware; English is LTR. Keep original text and normalize separately for matching. Android is the target; develop from macOS. No backend, accounts, ads or subscriptions.
- Write tests alongside the change, run the repository's lint/typecheck/tests, and test the feature on Android (real device preferred). If native/device validation cannot run, state exactly what was not verified. Never claim a mocked integration is working on-device.
- Stop at the stated acceptance criteria. Report changed files, migration(s), commands/tests and results, known limitations, and how to exercise the milestone. Make one clean commit/checkpoint if working in Git; do not implement the next stage.
