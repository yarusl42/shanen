# Stage 16 — Local media import and transcription

**Prerequisites:** Stage 01 dictionaries, stage 12 reusable selection/action model and stage 09 audio caching/playback; stage 11 examples/03 translation/07 niqqud for full transcript toolbar. Can be implemented independently of EPUB/PDF/OCR.
**Outcome:** A locally imported Hebrew video/audio file becomes an interactive timestamped learning transcript. Model and media processing stay on-device.

## Integration spike

- Android MediaExtractor/MediaCodec or equivalent native media decoder: extract audio track from local authorized video without creating unnecessary MP3 intermediate. Decode/resample to 16 kHz mono PCM for Whisper; process bounded chunks rather than full long videos in memory. Audio-only import directly decode.
- whisper.cpp via whisper.rn in Expo native development build. Candidate multilingual Whisper Base/Small (Small ~466 MB unquantized), Hebrew language explicitly selected; no .en model. Benchmark on user's phone with Hebrew speech for accuracy, wall time, memory, thermal limits. Consider a supported Hebrew-tuned model only if needed, verified and agreed; no cloud STT. Model download progress/hashes, storage guard. Keep no multiple heavyweight runtimes active unnecessarily.

## Work

- Add Media/Transcript library (secondary item, not replacing core training/reader), scoped to selected dictionary. Import local user-selected video/audio files; preserve original accessible media reference or copy with clear disk use. No external downloads, DRM bypass or remote URL support.
- Transcribe audio offline in cancellable jobs, save Hebrew segments with start/end timestamps and text; progress by audio duration/chunk, error/partial status. Treat silence/no speech as no transcript, not invented material. User can manually correct segments; preserve timing, source identity and annotation mapping.
- Show video/audio playback with linked transcript. Tap timestamp seeks to corresponding segment; optionally highlight current segment. Transcript text supports same single-tap/drag selection and four-action toolbar: Copy, Save with duplicate check, persistent Niqqud toggle, Translate dialog with optional example. Scope save to media's dictionary. Surrounding transcript supplies context.
- Optionally attach a selected original spoken segment to vocabulary entry as source media/timestamp reference, not a new synthesized TTS engine. Keep training audio prompts based on approved cached Hebrew TTS unless user explicitly selects original speech for that entry. Retain original media only while referenced; never silently delete user source.
- Jobs run foreground with visible status where practical; Android background limits mean resume/restart explicit, no guarantee long transcription completes with screen off. Persist partial progress if decoder/model supports safe resume.
- Hebrew and English only; retain transcript language/source explicitly, no auto cloud translations.

## Acceptance tests

- Real local Hebrew clip -> audio decode -> timestamped transcript while in airplane mode. Audio track absent/unsupported format/silence/wrong language handled honestly.
- Segment seek roughly matches speech; reviewed fixture assesses recognition errors and time accuracy. Test 1-min clip, longer clip, cancellation and low storage.
- Select transcript word, add to correct dictionary, detect duplicate, niqqud persists, translate/generate example in same dialog.
- No video or model uploads. Existing flashcards/reader work unchanged.

## Implementation contract

- Work only on this milestone, starting from the prerequisite app state. Preserve all previously accepted behavior. Do not implement later milestones preemptively, introduce empty future screens, or replace established modules without justification.
- Inspect the repository and existing dependency versions first. Use TypeScript, the existing Expo/React Native project, SQLite/Drizzle and feature-local boundaries; add dependencies only when required. Use migrations for schema changes, not destructive resets.
- Hebrew and English only. Hebrew input and layout are RTL-aware; English is LTR. Keep original text and normalize separately for matching. Android is the target; develop from macOS. No backend, accounts, ads or subscriptions.
- Write tests alongside the change, run the repository's lint/typecheck/tests, and test the feature on Android (real device preferred). If native/device validation cannot run, state exactly what was not verified. Never claim a mocked integration is working on-device.
- Stop at the stated acceptance criteria. Report changed files, migration(s), commands/tests and results, known limitations, and how to exercise the milestone. Make one clean commit/checkpoint if working in Git; do not implement the next stage.
