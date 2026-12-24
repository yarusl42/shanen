# Stage 01 — Multiple dictionaries and active-dictionary scope

**Prerequisite:** Stage 00 passes; manual vocabulary works with one seeded dictionary.
**Outcome:** Dictionary switching becomes a first-class navigation function, without introducing training or AI.

## Work

- Make dictionaries user-visible: create, rename, select and delete. Show the current dictionary name in the vocabulary header with a switcher. Persist activeDictionaryId locally; validate it on startup; if deleted, choose a remaining dictionary. Never strand the user without a dictionary (require at least one or recreate a clearly named default).
- Keep all vocabulary searches, add/edit/delete, examples and duplicate checks scoped to the active dictionary. Switching clears or reruns the search and closes any stale add/edit dialog.
- Preserve the stage-00 dictionary and existing entries. Do not reset data.
- Show simple word counts in the picker. Confirm deletion with the dictionary name and affected entry count; define transactional deletion of dependent rows. No silent cross-dictionary changes.
- Define the shared repository API to require dictionaryId; all future dictionary-scoped features must receive an explicit id, not infer it from an unrelated screen.

## Rules

- Identical words may exist in two dictionaries, with separate IDs, meanings and future learning progress.
- Dictionary names are nonblank; prevent confusing identical names or explicitly reject them.
- No moving/merging entries unless explicitly added later. No multiple dictionaries selected in the vocabulary list; multi-selection belongs to training.
- No transfer/import/export, AI, training or reader yet.

## Acceptance tests

- Existing MVP entries survive update under the original dictionary.
- Create A and B, add the same word to both, switch, search and edit each independently. Duplicate checks only consider active dictionary.
- Persist selected dictionary across restarts.
- Delete B, verify A is unaffected and no orphan entries remain. Cancel deletion leaves all data untouched.
- Fresh install and migration from stage 00 both pass; smoke-test that previous add/search behavior is unchanged.

## Implementation contract

- Work only on this milestone, starting from the prerequisite app state. Preserve all previously accepted behavior. Do not implement later milestones preemptively, introduce empty future screens, or replace established modules without justification.
- Inspect the repository and existing dependency versions first. Use TypeScript, the existing Expo/React Native project, SQLite/Drizzle and feature-local boundaries; add dependencies only when required. Use migrations for schema changes, not destructive resets.
- Hebrew and English only. Hebrew input and layout are RTL-aware; English is LTR. Keep original text and normalize separately for matching. Android is the target; develop from macOS. No backend, accounts, ads or subscriptions.
- Write tests alongside the change, run the repository's lint/typecheck/tests, and test the feature on Android (real device preferred). If native/device validation cannot run, state exactly what was not verified. Never claim a mocked integration is working on-device.
- Stop at the stated acceptance criteria. Report changed files, migration(s), commands/tests and results, known limitations, and how to exercise the milestone. Make one clean commit/checkpoint if working in Git; do not implement the next stage.
