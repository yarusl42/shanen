# Stage 07 — On-device Hebrew phonetics and niqqud

**Prerequisite:** Stage 00 vocabulary and add/edit dialog; later reader will consume the same service.
**Outcome:** Generate Hebrew vowel markings and readable Latin phonetics locally, with one shared phonetic pipeline.

## Technical spike

Use Phonikud (model for adding niqqud with phonetic marks + phonemizer) with onnxruntime-react-native or equivalent native ONNX runtime. Verify model license, concrete downloadable weights, tokenizer/preprocessing, postprocessing, stress/vocal-shva conventions and Android compatibility. Reimplement or port the reference pipeline in TypeScript/Kotlin as needed; Python is not a runtime dependency. Test the exact model on-device. Do not assume simply loading ONNX reproduces reference results.

If Phonikud cannot deliver acceptable pronunciation, evaluate ReNikud (~21 MB model described in prior discussion) for IPA only; it does not automatically provide conventional niqqud. Do not silently ship two engines or cloud phonetics. Report a blocked milestone if the single chosen pipeline cannot meet requirements.

## Work

- HebrewLanguageService with addNiqqud(hebrewText, context?) and phoneticTransliteration(hebrewText, context?), optional raw IPA for debugging. Preserve punctuation and token order. Use surrounding context when available; Hebrew homographs/isolated words can be ambiguous.
- Convert IPA/phoneme output to consistent readable Latin characters (e.g. sh, kh, ts; stress accents optional); English and Hebrew only, no Cyrillic transliteration or extra languages. Establish documented deterministic mapping; test against reference samples.
- Keep original Hebrew unchanged. Store optional generated niqqud and phonetic fields (with provenance/manual override and source text/version). User can correct them manually; on source edit invalidate stale generated values and offer regeneration, never silently replace a manual correction.
- Add explicit generation actions in Add/Edit dialog; show phonetics/niqqud in entry detail/list as appropriate. Model downloads on demand, progress/failure/retry, offline after install. Do not hold large runtime in memory when idle.
- Return contextual token-aligned vocalization when possible; preserve original token identity for future reader.

## Acceptance tests

- Native result matches reference implementation on a curated set of common Hebrew words and sentences, homographs, punctuation, stress and vocal shva; record mismatches and limitations. Minimum quality gate: user reviews a representative sample before using it to grade exercises.
- Generate fresh forms while offline after download; save and restart, manual corrections survive.
- Source edit does not leave stale generated forms silently displayed. Input remains usable when model missing.
- No training mode added here; no cloud API, reader, TTS or second phonetic engine without explicit agreement.

## Implementation contract

- Work only on this milestone, starting from the prerequisite app state. Preserve all previously accepted behavior. Do not implement later milestones preemptively, introduce empty future screens, or replace established modules without justification.
- Inspect the repository and existing dependency versions first. Use TypeScript, the existing Expo/React Native project, SQLite/Drizzle and feature-local boundaries; add dependencies only when required. Use migrations for schema changes, not destructive resets.
- Hebrew and English only. Hebrew input and layout are RTL-aware; English is LTR. Keep original text and normalize separately for matching. Android is the target; develop from macOS. No backend, accounts, ads or subscriptions.
- Write tests alongside the change, run the repository's lint/typecheck/tests, and test the feature on Android (real device preferred). If native/device validation cannot run, state exactly what was not verified. Never claim a mocked integration is working on-device.
- Stop at the stated acceptance criteria. Report changed files, migration(s), commands/tests and results, known limitations, and how to exercise the milestone. Make one clean commit/checkpoint if working in Git; do not implement the next stage.
