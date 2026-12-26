# Videos

The Videos tab keeps videos and recordings in Hebrew or English with their subtitles. The subtitles open as a text in the [reader](reader.md); the video opens in another app. There is no player. The code is in `src/features/media/` and `modules/media-audio/`.

**The app does not write down speech itself.** It did until 26 December 2026, with Whisper. The models took 1.7 GB, and the texts were not good enough. A phone that still has the models deletes them at the next start.

## Adding a video

| From | Subtitles | Thumbnail |
|---|---|---|
| YouTube | its own, if YouTube allows it | YouTube's picture |
| A link to a video or audio file (`https`) | attached by you | a frame of the video |
| Another web page | attached by you | the page's preview picture |
| A file on the phone | attached by you | a frame, or the cover |

**The video is never copied or moved.** The app keeps the address and a small picture. For a file it keeps Android's permission to read it; when the file is moved or deleted, its text stays. Videos from before migration 0010 still have a copy in the app, which is deleted with them.

Two addresses are saved. `address` is where a video was added from. `origin` is what opens; it can be edited to any link or file, and nothing else happens then.

## Attaching subtitles

*Add subtitles* on a video, or the subtitles icon when it has some already. They come from a file, a link to a file, or a YouTube link. A preview is shown first, and replacing a text asks when there is one.

- **Formats:** SRT, WebVTT, a transcript copied from YouTube (`1:05` and the words, line by line), and plain text, up to 5 MB. Plain text has no times.
- **Encodings:** UTF-8, UTF-16, and Windows-1255, which many Hebrew subtitles use.
- **Links** must lead to the file itself. Many sites show a web page first, which the app says.
- Subtitles are cut to fit a screen, so they are joined up to the end of a sentence. Descriptions of sounds, such as `[מוזיקה]`, are left out.

`subtitles.ts` reads the formats, `find-text.ts` the places.

## Where a text comes from

The thumbnail says it, because not every text can be expected to be right:

- **Imported:** a file or link you attached, or subtitles someone added on YouTube.
- **YouTube generated:** written by YouTube's speech recognition.
- **Generated:** written by an earlier version of this app.

A file you attach is always *Imported*, also if a machine wrote it: the file does not tell.

## YouTube

There is no official way to read the subtitles of other people's videos. The app asks YouTube the way YouTube's own apps do (`youtube.ts`), which **can stop working at any time** and is not covered by YouTube's terms. Subtitles by a person are preferred over generated ones, in the chosen language only.

When YouTube wants someone to sign in, also to check that no program is asking, the app stops and does not try to get around it. **On the emulator that happened with every attempt.** The video is then added with its title and picture, from YouTube's public service for links. Subtitles can still be attached: open the video on YouTube, show its transcript, and save it as a text file.

## Data

- `media`, `transcript_segment` and `transcript_annotation` belong to one dictionary. A segment is known by its start, which never changes.
- Correcting a segment keeps its time and what was there before. Niqqud moves along with the words that are still there.
- `vocabulary_source` links a word to where it was said. The word dialog shows the video and the time.
- Deleting a video deletes its text and thumbnail, never the video itself. Words that came from it stay.
