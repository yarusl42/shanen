# Stage 13 — EPUB import into the existing reader

**Prerequisite:** Stage 12 immersive TXT reader and document model.
**Outcome:** Import DRM-free EPUB into the same reader; no change in reading interaction.

## Work

- Accept EPUB from Android document picker. Validate ZIP container, EPUB mimetype/metadata where available, container.xml/OPF manifest and spine. Resolve relative internal paths safely; reject traversal, excessive expansion, encrypted/DRM-protected books (explain unsupported; no bypass).
- Parse spine in reading order. Convert chapter HTML/XHTML to the existing ordered block model. Preserve headings, paragraphs, lists, links as safe text/internal targets, direction, and basic emphasis where supported. Images can be retained as local bounded assets where feasible or explicitly show an omission placeholder. No executable scripts, forms, external resource requests, arbitrary file access or remote fonts.
- Generate stable IDs tied to source chapter/block indexes; ensure progress/navigation and annotation mapping survives reopen and font-size changes. Store original EPUB and extracted data locally within selected dictionary. Render lazily for large books.
- Expose import results: title, chapters/blocks, unsupported elements/warnings. All existing selection/save/niqqud/translate features work without a new reader.
- Preserve immersive rule: no new permanent chapter controls or browser chrome in the reading screen; chapter selection can remain in document library or be deferred rather than adding a third overlay control.

## Acceptance tests

- Import representative Hebrew RTL and English EPUB (authorized files), chapter order correct, paragraphs visible and text selectable.
- Existing four toolbar actions, dictionary scope, persistent niqqud and reading anchor work in chapter content.
- Broken ZIP, malicious path, unsupported/DRM book, overly large archive fail safely; cancel does not leave orphan document.
- No network requests while reading imported books. TXT reading unaffected.

## Implementation contract

- Work only on this milestone, starting from the prerequisite app state. Preserve all previously accepted behavior. Do not implement later milestones preemptively, introduce empty future screens, or replace established modules without justification.
- Inspect the repository and existing dependency versions first. Use TypeScript, the existing Expo/React Native project, SQLite/Drizzle and feature-local boundaries; add dependencies only when required. Use migrations for schema changes, not destructive resets.
- Hebrew and English only. Hebrew input and layout are RTL-aware; English is LTR. Keep original text and normalize separately for matching. Android is the target; develop from macOS. No backend, accounts, ads or subscriptions.
- Write tests alongside the change, run the repository's lint/typecheck/tests, and test the feature on Android (real device preferred). If native/device validation cannot run, state exactly what was not verified. Never claim a mocked integration is working on-device.
- Stop at the stated acceptance criteria. Report changed files, migration(s), commands/tests and results, known limitations, and how to exercise the milestone. Make one clean commit/checkpoint if working in Git; do not implement the next stage.
