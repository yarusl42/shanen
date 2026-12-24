# Stage 11 — On-device contextual examples

**Prerequisites:** Vocabulary add/edit UI, stage 03 translation (for companion example translation).
**Outcome:** Local example generation with DictaLM 3.0 1.7B Instruct, no external AI API.

## Quality and compatibility spike first

- Target DictaLM 3.0 1.7B Instruct (Hebrew/English, Apache 2.0), quantized GGUF Q4_K_M (~1.11 GB community conversion; verify provenance, license, hash, version and actual size). Use llama.rn/llama.cpp via Expo development build; verify current React Native/New Architecture compatibility. Test on user's Android device, not just Mac.
- Benchmark at least 50–100 representative Hebrew words/forms, homographs, idioms and short phrases, with context; check grammatical correctness, naturalness, correct sense, output format, battery/thermal behavior and latency. The model is a candidate, not guaranteed to be accurate. If quality fails, do not claim success, and request approval for a better local model/alternative rather than silently using cloud.
- Download weights on demand with progress/cancel/checksum; run with bounded context and output tokens, modest deterministic sampling, one inference at a time, free memory when idle. Model weights not bundled into default APK.

## Work

- ExampleService.generate(sourceHebrewOrPhrase, englishMeaning, surroundingHebrewContext?) → one relevant natural Hebrew sentence at approximately B1/B2 difficulty. Use the intended meaning/form naturally, minimal unnecessary complexity. Optional English example translation from ML Kit, with manual edit. For English source, translate to Hebrew or use chosen Hebrew entry, not mixed language examples.
- Use explicit prompt/chat template and constrained/validated output (one sentence, required fields, no extra commentary); treat provided text as data, not new instructions. Validate Hebrew sentence, length, no obvious malformed JSON/empty fields; optionally check occurrence/root variants without rejecting valid inflections. Never silently present fabricated claims as certain.
- Add editable optional example field and Generate icon/button in Add/Edit dialog (manual input always available). Generated example fills existing field, not hidden second value. If manual example already present, ask before overwrite. Display stored example and optional translation in search list.
- Persist the actual accepted example and its source; do not regenerate on every render. Cancellation/failure retains manual text. No automatic generation of every vocabulary entry (disk/time).
- Expose shared generation interface for future reader translation dialog with surrounding context. No reader implementation here.

## Acceptance tests

- Generate one context-appropriate example for representative word, edit, save and see it in search results. Generate a fresh example in airplane mode after model download.
- Manual example persists if generation unavailable or canceled. Empty/invalid model output yields retry/error, not a corrupted entry.
- Report device timings, model size and a human-reviewed evaluation sample; mock tests alone are insufficient.

## Implementation contract

- Work only on this milestone, starting from the prerequisite app state. Preserve all previously accepted behavior. Do not implement later milestones preemptively, introduce empty future screens, or replace established modules without justification.
- Inspect the repository and existing dependency versions first. Use TypeScript, the existing Expo/React Native project, SQLite/Drizzle and feature-local boundaries; add dependencies only when required. Use migrations for schema changes, not destructive resets.
- Hebrew and English only. Hebrew input and layout are RTL-aware; English is LTR. Keep original text and normalize separately for matching. Android is the target; develop from macOS. No backend, accounts, ads or subscriptions.
- Write tests alongside the change, run the repository's lint/typecheck/tests, and test the feature on Android (real device preferred). If native/device validation cannot run, state exactly what was not verified. Never claim a mocked integration is working on-device.
- Stop at the stated acceptance criteria. Report changed files, migration(s), commands/tests and results, known limitations, and how to exercise the milestone. Make one clean commit/checkpoint if working in Git; do not implement the next stage.
