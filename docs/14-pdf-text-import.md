# Stage 14 — Text-based PDF to reflowable reader content

**Prerequisite:** Stage 12 reader/document model; EPUB importer independent.
**Outcome:** Import PDFs with embedded text and convert them into readable, selectable reflowable content. Not a pixel-perfect PDF recreation.

## Technical spike

Use PDF.js (e.g. isolated local WebView) or Android PDF text extraction API if appropriate; verify actual Android compatibility, licensed dependency and embedded Hebrew text order. PDF.js exposes positioned text items; do not assume getTextContent concatenation preserves RTL paragraph order. Use a curated set of Hebrew and English files with single/multi-column pages, punctuation, mixed direction and headers/footers.

## Work

- Pick/store original PDF in selected dictionary; identify page count and pages with embedded text. Extract page text and geometry; group lines/paragraphs, establish logical reading order per page (RTL for Hebrew, LTR for English; mixed-direction text handled carefully), preserve page provenance.
- Convert to same internal document blocks/IDs and reader behavior from stage 12. Prefer readable text to precise layout. Preserve headings/simple paragraph breaks where reliable, tables/multi-column/footnotes best effort, never silently invent missing text. Provide import preview/warnings and optional page range. No server conversion.
- Long PDFs: process pages incrementally, progress and cancel; safe memory bounds. Final publish transaction only after successful import, or explicitly mark partial page coverage and ask confirmation. Keep original bytes and extracted data; failed imports leave no phantom docs.
- If page lacks usable text, clearly report scanned/image-only or extraction failure and mark page unavailable until OCR stage. Do not claim visual text has been recovered. Mixed pages retain successful text and report missing pages.
- No direct PDF modification, annotations on original pages, external sources or DRM bypass. If user wants original-page viewing later, it is out of scope now.

## Acceptance tests

- Hebrew and English text PDFs convert locally, logical sentences/word order match visual source for supported sample pages; show warnings for complex layout.
- Reflow/font sizing, selection, vocabulary save/duplicate state, niqqud and examples work from same reader. Source PDF unchanged on disk.
- Image-only PDF detected and reported. Mixed pages not silently lost.
- Cancel/error/large PDF handling tested, extraction results stable across reopen. Provide before/after text examples from local test fixtures; test offline.

## Implementation contract

- Work only on this milestone, starting from the prerequisite app state. Preserve all previously accepted behavior. Do not implement later milestones preemptively, introduce empty future screens, or replace established modules without justification.
- Inspect the repository and existing dependency versions first. Use TypeScript, the existing Expo/React Native project, SQLite/Drizzle and feature-local boundaries; add dependencies only when required. Use migrations for schema changes, not destructive resets.
- Hebrew and English only. Hebrew input and layout are RTL-aware; English is LTR. Keep original text and normalize separately for matching. Android is the target; develop from macOS. No backend, accounts, ads or subscriptions.
- Write tests alongside the change, run the repository's lint/typecheck/tests, and test the feature on Android (real device preferred). If native/device validation cannot run, state exactly what was not verified. Never claim a mocked integration is working on-device.
- Stop at the stated acceptance criteria. Report changed files, migration(s), commands/tests and results, known limitations, and how to exercise the milestone. Make one clean commit/checkpoint if working in Git; do not implement the next stage.
