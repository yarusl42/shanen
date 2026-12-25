# Transcripts

A video or recording in Hebrew or English becomes a text with times, made on the phone. Tap a time to hear it; tap or drag over words for the same four actions as in the [reader](reader.md). The code is in `src/features/media/` and `modules/media-audio/`.

## Steps

1. **Import** copies the file to `media/<id>/original` in the app's documents directory. The chosen file is only read.
2. **Decode:** `MediaExtractor` and `MediaCodec` give the sound, which is mixed to one channel and resampled to 16 kHz while it is decoded, into a temporary file. It takes about 2 MB a minute and is deleted afterwards.
3. **Find speech:** Silero VAD, a part of the app, says where someone speaks. Where nobody does, nothing is transcribed.
4. **Check the language:** Whisper Base listens to up to three places. If the chosen language is in none of them, the app says what it heard instead and writes nothing, unless you insist.
5. **Transcribe** in windows of up to 28 seconds, cut in pauses. Each is saved at once, so stopping loses at most one window. Speech of 1.5 seconds or more that got no text is listened to again, since the model sometimes skips a sentence.

Only one transcript is made at a time, and never while the model for example sentences is loaded.

## Models

| | Size | Licence | Use |
|---|---:|---|---|
| ivrit.ai Whisper Large v3 Turbo | 1.62 GB | Apache 2.0 | transcripts |
| Whisper Base, 5 bits | 60 MB | MIT | language |
| Silero VAD 6.2 | 0.9 MB, in the app | MIT | where there is speech |

They run with whisper.cpp through `whisper.rn`. Downloads are from fixed revisions, checked by SHA-256.

**Why this one.** Compared on a Mac with read sentences from FLEURS (CC BY 4.0), in five packs of up to 28 seconds. Wrong characters count more than wrong words, since Hebrew has several right spellings of many words:

| | Words wrong | Characters wrong |
|---|---:|---:|
| Whisper Small, 5 bits | 58% | 31% |
| Whisper Large v3 Turbo, 5 bits | 28% | 12% |
| ivrit.ai Turbo | 25% | 19%, mostly two skipped sentences |

The skipped sentence that was tried came back nearly right when it was heard alone, which is why the app listens again. In silence and noise the first two invented text ("תודה רבה"); the last wrote nothing. ivrit.ai's model takes every language for Hebrew, so Whisper Base checks it: it recognized 20 of 24 short Hebrew sentences, and the test sentences in English, Russian and French.

This is a small sample of clearly read sentences. Conversations, music and noise will be worse.

## Limits

- Speech that is far quieter than the rest is taken for silence and left out.
- The same line a third time in a row is left out, because that is usually the model repeating itself.
- Stopping can take about 20 seconds, until the model looks up.
- Android cuts the connection of an app in the background, so a download pauses there. It continues where it was.

## Data

- `media`, `transcript_segment` and `transcript_annotation` belong to one dictionary. A segment is known by its start, which never changes.
- Correcting a segment keeps its time and what was recognized. Niqqud moves along with the words that are still there.
- `vocabulary_source` links a word to where it was said. You can hear it in the word dialog; exercises keep using the made speech.
- Deleting a video deletes the app's copy, never the original. Words that came from it stay.
