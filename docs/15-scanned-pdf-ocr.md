# Stage 15 — Scanned PDF recognition (Hebrew + English)

**Prerequisite:** Stage 14 PDF import and stage 12 reader.
**Outcome:** Recover text from image-only pages locally and put it into the existing reader.

## Technical spike

Use Tesseract OCR Android-compatible native library with Hebrew (heb) and English (eng) traineddata. Verify current integration and actual model sizes/licensing. ML Kit text translation is not OCR; its text recognition is not the chosen Hebrew engine. Render pages with Android PDF renderer or existing PDF pipeline, use a bounded DPI/resolution, and test RTL mixed text on representative scans.

## Work

- Detect pages with no usable embedded text; offer OCR on missing pages or selected pages. Keep good existing extracted text; allow deliberate OCR fallback for bad extraction, never overwrite manually accepted text silently.
- Download/store language assets on demand if not bundled; progress per page, cancellation, memory limits, optional page range and language auto/specified he+en. Use one or bounded worker(s), avoid overheating/battery drains in large books.
- Extract words/lines/confidence; reconstruct paragraph/reading order and preserve page mapping. Raw OCR may contain wrong spelling, punctuation or reordered columns; display clear quality warning and preview, allow manual correction or skip page. No hallucinated completion of unreadable content.
- Store approved output as ordinary reader blocks. Preserve stable IDs on an already accepted document where feasible; if re-OCR changes text and mapping, warn and retain prior annotations as unresolved instead of applying them to unrelated tokens. Keep original PDF.
- Everything offline after assets installed; no document upload.

## Acceptance tests

- Scan-only Hebrew and English PDF produce readable text; compare against manually transcribed fixture samples, report accuracy and limitations.
- Mixed PDF extracts existing text first; only missing pages OCR'd. Low-quality scan warning and cancel path work.
- Reader select/save/niqqud/translate operate on OCR output, persistent annotations remain tied to correct text.
- Missing model/no storage/error handling, real Android memory behavior and offline OCR verified.

## Implementation contract

- Work only on this milestone, starting from the prerequisite app state. Preserve all previously accepted behavior. Do not implement later milestones preemptively, introduce empty future screens, or replace established modules without justification.
- Inspect the repository and existing dependency versions first. Use TypeScript, the existing Expo/React Native project, SQLite/Drizzle and feature-local boundaries; add dependencies only when required. Use migrations for schema changes, not destructive resets.
- Hebrew and English only. Hebrew input and layout are RTL-aware; English is LTR. Keep original text and normalize separately for matching. Android is the target; develop from macOS. No backend, accounts, ads or subscriptions.
- Write tests alongside the change, run the repository's lint/typecheck/tests, and test the feature on Android (real device preferred). If native/device validation cannot run, state exactly what was not verified. Never claim a mocked integration is working on-device.
- Stop at the stated acceptance criteria. Report changed files, migration(s), commands/tests and results, known limitations, and how to exercise the milestone. Make one clean commit/checkpoint if working in Git; do not implement the next stage.
