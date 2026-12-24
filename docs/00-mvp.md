# Stage 00 — MVP: single-dictionary vocabulary app

**Prerequisite:** Empty project, or inspect an existing Expo repository first.
**Outcome:** A standalone Android app for manually collecting and finding Hebrew/English vocabulary. It must be genuinely useful even if no later stage is built.

## In scope

- Initialize an Expo + React Native + TypeScript application. Use SQLite via expo-sqlite with Drizzle ORM; use Expo Router if navigation needs it. Prefer built-in React state and StyleSheet; Zustand/NativeWind are optional, not required to ship the MVP.
- One local dictionary, provisioned automatically on first launch. No dictionary picker, create/delete dictionary UI, or multiple dictionaries.
- One primary vocabulary screen, with a search input and a plus/Add icon immediately to its right. Search Hebrew or English as the user types; search results display the Hebrew, English, and any example sentence with its translation.
- Add vocabulary dialog: prefill source text from the search input in the corresponding Hebrew or English field (detect Hebrew script when unambiguous). Offer explicit Hebrew and English inputs, optional example sentence, and optional example translation. All entry is manual at this stage. Both words and phrases/sentences are valid.
- Save, open/edit, and delete an entry (confirm deletion); empty and no-results states. Return to the list after saving and show the new entry.
- Duplicate checking on add and edit within the single dictionary: compare normalized Hebrew and English text. Notify when either side matches; exact same pair should link to the existing entry rather than silently duplicate. Permit intentionally different meanings/translations for the same Hebrew form, after explicit confirmation. Do not flag an entry as its own duplicate while editing.

## Minimal UI

- Header: vocabulary screen title only. Search row: input plus add button. List: Hebrew heading, English translation; example and example translation only when provided.
- Dialog: Hebrew input, English input, example input, optional example translation, Save and Cancel; validation and duplicate message. Required: both language fields (nonblank). No decorative dashboard, progress bars or inactive AI buttons.
- Hebrew text must display with correct direction even when surrounded by English. Support soft keyboard, scrolling, and add/edit on small Android screens.

## Suggested persistence

Use stable UUIDs and ISO timestamps or UTC epoch milliseconds consistently. Minimal schema:
- dictionary: id, name, createdAt; exactly one seeded default dictionary, not user-visible as a switcher. This tiny schema avoids a destructive migration in stage 01.
- vocabulary: id, dictionaryId FK, hebrew, english, hebrewNormalized, englishNormalized, exampleHebrew nullable, exampleEnglish nullable, createdAt, updatedAt; indexes on dictionaryId and normalized forms.
- Preserve the user's original spelling; Unicode NFC, trim, collapse whitespace, and strip Hebrew vowel/cantillation marks for duplicate/search keys (do not strip meaningful Hebrew letters). Case-fold English for search. Do not use normalized strings for display.
- All reads/writes through a repository; no direct SQL in React components. Use parameterized queries and transactional migration/seed.

## Out of scope, explicitly

No translation API, example AI, phonetics, niqqud generation, audio, training, review data, notifications, file import/export, PDF/EPUB, reader, media, authentication, cloud sync, backend, or multi-dictionary screens.

## Acceptance tests

1. Fresh install opens the vocabulary screen with one implicit dictionary and no network requirement.
2. Add Hebrew + English entry, with and without examples; restart the app; both persist and examples are visible in search results.
3. Search fragments in both languages, including Hebrew with and without niqqud; search input immediately before Add pre-fills the dialog.
4. Edit an entry, cancel a draft, delete with confirmation. Invalid blank fields are rejected.
5. A duplicate pair cannot be accidentally created; a homograph with a distinct meaning can be deliberately added; edit does not self-match.
6. Android app builds and runs without API keys, internet or a development server in the standalone build.
7. Unit tests cover normalization and duplicate decisions; repository tests cover create/read/update/delete and scoped lookups.

## Exit gate

Install a standalone Android APK on the user's phone, open it in airplane mode and demonstrate the complete manual add/search/edit/delete workflow. If the environment cannot produce a device build, document the exact command and untested portion.

## Implementation contract

- Work only on this milestone, starting from the prerequisite app state. Preserve all previously accepted behavior. Do not implement later milestones preemptively, introduce empty future screens, or replace established modules without justification.
- Inspect the repository and existing dependency versions first. Use TypeScript, the existing Expo/React Native project, SQLite/Drizzle and feature-local boundaries; add dependencies only when required. Use migrations for schema changes, not destructive resets.
- Hebrew and English only. Hebrew input and layout are RTL-aware; English is LTR. Keep original text and normalize separately for matching. Android is the target; develop from macOS. No backend, accounts, ads or subscriptions.
- Write tests alongside the change, run the repository's lint/typecheck/tests, and test the feature on Android (real device preferred). If native/device validation cannot run, state exactly what was not verified. Never claim a mocked integration is working on-device.
- Stop at the stated acceptance criteria. Report changed files, migration(s), commands/tests and results, known limitations, and how to exercise the milestone. Make one clean commit/checkpoint if working in Git; do not implement the next stage.
