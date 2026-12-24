# Stage 12 — Immersive interactive reader (TXT only)

**Prerequisites:** Stage 01 dictionaries; stage 03 translation; stage 07 niqqud; stage 11 example generation. Vocabulary addition/duplicate logic already exists.
**Outcome:** End-to-end reading experience with plain text. The reader UI and annotations are fully usable before any complicated file formats are added.

## Library and data

- Add Reader item to navigation. Outside reading view, show imported documents scoped to selected dictionary, title, last reading position and delete/open actions. Import UTF-8 TXT with Android document picker; copy to app-controlled persistent storage as needed. Validate encoding/size, allow user title (filename default), preserve original. Never modify original document.
- Associate each document with a dictionaryId on import; reader commands act on that dictionary, fixed for the open reader session. If the user switches dictionaries, other dictionary's documents/annotations/vocab do not leak.
- Normalize to structured internal document model: document id, ordered blocks/paragraphs with stable IDs, token ranges with stable token IDs (logical text order), language/direction, optional source-location mapping. Store reading progress using logical paragraph/token anchor and offset, not viewport pixel alone. Escape original text; render with dir=auto/RTL rules. Format text without asking LLM to rewrite it.

## Immersive reading view: hard UX requirement

- When opening a book, display **only the reading content**: no toolbar, page title, bottom navigation, buttons, progress banner, floating buttons or other persistent app chrome. Use Android immersive/edge-to-edge behavior where supported; do not fight OS accessibility or system gesture requirements.
- Reserve a small, invisible top area inside a blank reading margin (proposed gesture zone, adjustable after testing). Tapping there reveals a transient overlay offering exactly: Back to reader library and Font size (decrease/increase). No overlay on entry. Tapping outside, scrolling or the zone again hides it. Persist font size preference. Preserve reading anchor during font changes. System back also works. This area must not steal word taps or drag handles.
- Tap a word once to select it; drag selection handles to widen/narrow to words, phrases or sentences. Use browser/native selection or controlled token mapping with robust RTL behavior; maintain logical selected range. Tap outside clears selection. Scroll must not falsely select a word; accessibility supports keyboard/selection where practical.
- Selection shows a compact floating toolbar adjacent to the selected text, viewport-clamped, with **exactly four icon actions**: Copy, Save, Niqqud, Translate. Icons have accessible labels but no permanent text labels. Show saved/toggled state on relevant icons. No full-screen/modal interruption except Translate (and destructive confirmation if separately necessary).

## Four toolbar actions

1. Copy: copy selected plain text, including currently displayed niqqud if selected; short feedback. No database changes.
2. Save: check active document dictionary using same normalized duplicate logic as manual add. If exact existing entry, show filled bookmark/saved state and never duplicate. For new text, create a pending draft or open existing Add dialog prefilled with selected Hebrew/English, with optional translation/example generation. For a Hebrew selection, propose the surrounding sentence as an editable example (when appropriate); translate into same field upon action. On actual save, update icon immediately; Cancel does not set saved. Existing match with ambiguous meaning should offer existing entry/intentional new meaning, not silently choose. Saved state indicates the selection has an entry in this dictionary; tapping a saved icon opens existing entry rather than destructive unsave (proposed policy).
3. Niqqud: Hebrew selection only. Generate using context from surrounding paragraph/sentence, add markings **directly into rendered text**. Persist them for those exact selected occurrences, including after closing/reopening/restarting. Do not change original source text or apply to all instances of the same word. On clicking the active Niqqud icon again, remove markings added by the app on that selection, restoring original (including pre-existing niqqud). For partial overlap, operate token-wise: if all selected Hebrew tokens have app annotations, remove selected ones; otherwise add missing ones. Preserve stable range IDs despite changing visible text. If model cannot align safely, show failure, don't corrupt text. English-only selection disables icon.
4. Translate: open dialog with selected text and English/Hebrew translation through local ML Kit. Show Generate example button in same dialog; local DictaLM uses selected phrase, meaning and nearby context to generate Hebrew example, then show example and translation in that same dialog. No transition to a second page; support manual selection cancellation/error. No automatic save on translate.

## Implementation boundaries

- Render reflowable RTL-aware HTML in React Native WebView or equivalent; never execute imported content/scripts. Use a strictly validated bridge for selection/actions; local content only. Avoid arbitrary JS injection and remote navigation. Keep display annotations separate from source. Render blocks lazily for long documents if needed. ReaderState (per document anchor and font preference) and Annotation (document/block/token identity, kind, applied text) stored in SQLite. Saved words live in vocabulary, not duplicate reader-only records.
- Models may be missing; clear statuses, manual word capture still possible. All toolbar features once models installed work offline; no automatic cloud audio needed.
- No PDF/EPUB/OCR/video in this stage. Shared import interface returns the same internal document model for future formats.

## Acceptance tests

- Open reader: only content is visible. Tap blank top zone → Back and font-size overlay only; tap outside hides it. Word tap never opens navigation overlay. Font size changes preserve reading anchor.
- RTL Hebrew selection one word, drag across words/line, Copy exact text. Save new, cancel draft, save exists, different dictionary duplicate independently.
- Toggle niqqud on a specific occurrence, close/reopen and restart; markings persist only there. Toggle off restores original. Test overlapping spans and already vocalized text.
- Translation dialog displays local translation; Generate example appears in same dialog and uses context. All work offline with installed models. Test long TXT, empty/invalid encoding and mixed Hebrew/English.

## Implementation contract

- Work only on this milestone, starting from the prerequisite app state. Preserve all previously accepted behavior. Do not implement later milestones preemptively, introduce empty future screens, or replace established modules without justification.
- Inspect the repository and existing dependency versions first. Use TypeScript, the existing Expo/React Native project, SQLite/Drizzle and feature-local boundaries; add dependencies only when required. Use migrations for schema changes, not destructive resets.
- Hebrew and English only. Hebrew input and layout are RTL-aware; English is LTR. Keep original text and normalize separately for matching. Android is the target; develop from macOS. No backend, accounts, ads or subscriptions.
- Write tests alongside the change, run the repository's lint/typecheck/tests, and test the feature on Android (real device preferred). If native/device validation cannot run, state exactly what was not verified. Never claim a mocked integration is working on-device.
- Stop at the stated acceptance criteria. Report changed files, migration(s), commands/tests and results, known limitations, and how to exercise the milestone. Make one clean commit/checkpoint if working in Git; do not implement the next stage.
