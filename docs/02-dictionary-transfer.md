# Stage 02 — Dictionary-scoped import and export

**Prerequisite:** Stage 01 passes.
**Outcome:** Vocabulary can be exported and imported into the selected dictionary without cloud storage.

## Work

- Add Import and Export actions to dictionary management (not the immersive reader). Use Android document picker and share/save flow; use local files, not a network service.
- Implement a documented, versioned UTF-8 JSON format: format identifier, schemaVersion, exportedAt, dictionaryName metadata, entries with Hebrew, English, optional exampleHebrew/exampleEnglish. Preserve Unicode and examples; avoid exposing unnecessary internal IDs/settings. Export only active dictionary.
- Import into the active dictionary, regardless of the source file's name. Preview valid, invalid, exact duplicate and potential homograph counts; show confirmation before committing. Skip exact duplicate pairs by default; require explicit decision for distinct meanings that share a normalized side. Never silently overwrite an existing entry's text.
- Validate size and schema, strip unsafe fields, bound parsing and entry length sensibly, and batch database writes transactionally. Invalid rows are reported with row index, not silently swallowed. Allow importing the valid subset after confirmation.
- Fresh IDs in destination; duplicate detection must use the same repository normalization logic as manual addition. Future formats may extend the declared version; unsupported versions fail clearly.
- Provide success summary (added/skipped/invalid); cancel or failed import must not mutate data.

## Non-goals

- No PDF, EPUB, TXT reader imports, ZIP backup, media, images, cloud sync or merging learning schedules. JSON is a deliberate first portable format; CSV is not required.
- No export of review history until full backup stage. Do not conflate dictionary content transfer and full application backup.

## Acceptance tests

- Export A while B has different content; file includes A only. Import into B after preview; examples and Hebrew text round-trip exactly.
- Import same file twice; exact duplicates skipped. Different translations surface for confirmation.
- Malformed/unsupported/oversized file fails safely. Cancel leaves database unchanged.
- Android opens file picker and can share a real JSON file offline.

## Implementation contract

- Work only on this milestone, starting from the prerequisite app state. Preserve all previously accepted behavior. Do not implement later milestones preemptively, introduce empty future screens, or replace established modules without justification.
- Inspect the repository and existing dependency versions first. Use TypeScript, the existing Expo/React Native project, SQLite/Drizzle and feature-local boundaries; add dependencies only when required. Use migrations for schema changes, not destructive resets.
- Hebrew and English only. Hebrew input and layout are RTL-aware; English is LTR. Keep original text and normalize separately for matching. Android is the target; develop from macOS. No backend, accounts, ads or subscriptions.
- Write tests alongside the change, run the repository's lint/typecheck/tests, and test the feature on Android (real device preferred). If native/device validation cannot run, state exactly what was not verified. Never claim a mocked integration is working on-device.
- Stop at the stated acceptance criteria. Report changed files, migration(s), commands/tests and results, known limitations, and how to exercise the milestone. Make one clean commit/checkpoint if working in Git; do not implement the next stage.
