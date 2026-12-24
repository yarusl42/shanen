# Hebrew–English learning app: staged agent implementation plan

## How to use these files

This is a personal Android application, developed on macOS (M1) using Expo + React Native + TypeScript. The defining feature is timed vocabulary repetition. Reading, translation, audio and AI help acquire vocabulary; they do not replace the repetition engine.

Give the implementation agent **one stage file at a time**, along with the existing repository. Each specification is a complete scoped assignment with prerequisites, exclusions, concrete behavior and acceptance tests. Branch/commit at each stage and verify it before moving on. Do not paste all stages into a single agent's task or ask it to build the entire app at once. The milestones are cumulative, not 18 separate apps: each can stop at a useful, runnable state; dependencies are explicit, independent branches can be postponed where stated.

Recommended order below goes from simplest product to increasingly complex native/AI and document/media work. No requirement to finish optional branches to benefit from the core.

| Stage | Plan file | What is usable afterward | Dependency |
|---:|---|---|---|
| 00 | [00-mvp.md](00-mvp.md) | One dictionary, manually add/search/edit/delete words and examples | None |
| 01 | [01-dictionaries.md](01-dictionaries.md) | Dictionary switcher and independent word collections | 00 |
| 02 | [02-dictionary-transfer.md](02-dictionary-transfer.md) | Dictionary-scoped JSON import/export | 01 |
| 03 | [03-local-translation.md](03-local-translation.md) | On-device Hebrew↔English translation in the word dialog | 00/01 |
| 04 | [04-review-engine-flashcards.md](04-review-engine-flashcards.md) | Training setup, independent flashcards, timed review engine | 01 |
| 05 | [05-text-recognition.md](05-text-recognition.md) | Text multiple-choice mode | 04 |
| 06 | [06-notifications.md](06-notifications.md) | Local reminders, per-mode notification settings | 04 |
| 07 | [07-phonetics-niqqud.md](07-phonetics-niqqud.md) | Hebrew niqqud and Latin phonetics | 00 |
| 08 | [08-phonetic-writing.md](08-phonetic-writing.md) | Latin→Hebrew typed mode | 04, 07 |
| 09 | [09-cloud-tts.md](09-cloud-tts.md) | Generate Hebrew audio once and play permanently offline | 00 |
| 10 | [10-audio-training.md](10-audio-training.md) | Typed English, Hebrew dictation and listening multiple choice; all seven modes with 08 | 04, 05, 09; 08 recommended |
| 11 | [11-local-example-generation.md](11-local-example-generation.md) | Local context-aware example generation | 00, 03 |
| 12 | [12-immersive-reader-txt.md](12-immersive-reader-txt.md) | Distraction-free TXT reader and four selection actions | 01, 03, 07, 11 |
| 13 | [13-epub-import.md](13-epub-import.md) | EPUB reading | 12 |
| 14 | [14-pdf-text-import.md](14-pdf-text-import.md) | Text-based PDFs, reflowable reader | 12 |
| 15 | [15-scanned-pdf-ocr.md](15-scanned-pdf-ocr.md) | Hebrew/English scanned PDF OCR | 14 |
| 16 | [16-video-audio-transcription.md](16-video-audio-transcription.md) | Offline timestamped media transcript | 01, 03, 07, 09, 11, 12 |
| 17 | [17-full-backup-release.md](17-full-backup-release.md) | Restorable backups, standalone release and regression checks | Any installed feature set; 00–16 for full product |

### Smallest viable product

Stage 00 only: one implicit dictionary, search in both languages, manual add/edit/delete with optional example and example translation, duplicate checks, local persistence. **No AI, reader, imports, multiple dictionary UI, training, flashcards or notifications.** The MVP is a manual vocabulary manager, intentionally not the final learning product.

### Milestones worth stopping at

- **Manual vocabulary MVP:** 00.
- **Practical vocabulary manager:** 01–03.
- **First learning product:** 04–06 (two flashcard directions, Hebrew text MCQ and reminders).
- **Complete training product:** 07–10 (Latin phonetic writing + three audio modes; all seven).
- **Enriched language learner:** 11–12 (native example generation and immersive reader).
- **Complete content import:** 13–16; each can be independently deferred when its dependencies permit.
- **Personal data ownership and delivery:** 17.

## Product invariants

- English and Hebrew only; Latin phonetic transcription, no Russian or other language modes.
- Active dictionary scopes vocabulary search/add/import/export and documents/media; training may select several dictionaries, but a session selects one training mode. The same word in different dictionaries has independent IDs and progress.
- Seven modes, each with an independent due time and learning history:
  1. Flashcard Hebrew → English, reveal and self-assess (correct/incorrect).
  2. Flashcard English → Hebrew, reveal and self-assess.
  3. Listening translation: Hebrew audio → typed English.
  4. Text recognition: Hebrew text → select English translation.
  5. Phonetic writing: Latin phonetics → typed Hebrew.
  6. Audio dictation: Hebrew audio → typed Hebrew.
  7. Listening recognition: Hebrew audio → select English translation.
- Timed intervals configured globally (default 1h, 1d, 3d, 7d, 14d, 30d, 60d, 90d, 180d). No completion credit across modes. First-attempt wrong never becomes a first-attempt success; retries until remembered, skip available after third failed attempt, summary at end. Notification toggles are per mode and do not affect review state.
- Reader opens without controls/chrome. Specific blank tap zone reveals only Back and Font size. Single tap selects word; drag expands selection; exactly four contextual icons: Copy, Save/check duplicates, Niqqud toggle persistently in-place, Translate modal with Generate example in same modal. Original source unchanged.
- Local database/File storage, no backend, account or subscription. No alternative cloud models. Google Cloud TTS is the only recurring internet-dependent capability. Cache generated audio permanently; audio-dependent training works offline with cached audio. Model downloads and initial credentials require connectivity.

## Technology map (candidates, validate at integration stage)

| Area | Target |
|---|---|
| App | Expo / React Native / TypeScript; Android-first, developed on macOS |
| Navigation/storage | Expo Router, expo-sqlite, Drizzle; simple shared state, expo-file-system |
| Translation | Google ML Kit on-device HE/EN |
| Phonetics/niqqud | Phonikud through ONNX runtime; validate before integrating |
| Example generation | DictaLM 3.0 1.7B Instruct GGUF (Q4 ~1.11 GB), llama.rn |
| TTS | Google Cloud Hebrew WaveNet, expo-audio + persistent file cache |
| Local reminders | expo-notifications |
| Reader | Local WebView rendering sanitized structured text |
| Document imports | TXT, EPUB archive parser, PDF.js or validated native extraction, Tesseract OCR for Hebrew/English |
| Media | Android audio decoding/resampling, whisper.cpp / whisper.rn (multilingual Base/Small) |
| Build | Expo development client for native modules, local APK for standalone use |

Do not install every library in MVP. Native modules require compatible Expo SDK and Android build tools; validate each in its own stage. Do not assume Expo Go supports custom native code. Local models are candidates; measure Hebrew accuracy and real phone performance. Google Cloud's free monthly allowance is not a hard spending guarantee: billing and secure authentication need validation before TTS integration.

## Agent handoff discipline

For every completed stage, preserve earlier behavior, use local migrations, run automated tests and a real Android smoke test when possible, record device-tested vs merely mocked features, and provide reproducible run commands. Do not introduce a backend, another language, unrequested AI provider or advanced features to work around a blocker. If a prerequisite is missing, implement only the necessary prerequisite stage first or report it. Never silently expand the scope.

## Proposed implementation decisions (not explicit user requirements)

- MVP uses a hidden seeded dictionary ID to simplify later schema migration; JSON is first transfer format.
- Fixed review ladder and failure reset to 1 day after eventual correct; deliberate early practice doesn't advance schedule. Skipped cards remain due next session. User may change these rules before giving stage 04 to an agent.
- Reader overlay tap zone is a small blank top margin; saving a new selection opens a prefilled add dialog, and tapping saved icon opens existing entry, not deletes it. A persistent niqqud toggle is per occurrence, with original text unchanged.
- Manual translation/example editing, accepted alternate spellings/translations, local model availability checks and downgrade-safe backups help avoid inaccurate grading and unrecoverable data.
- The native integrations have not been implemented or benchmarked here; each has a technical spike plus exit gate before dependents use it.
