# Reader

Texts from TXT, Markdown, EPUB and PDF files, read inside the app. Everything runs on the phone; no text or page leaves it. The code is in `src/features/reader/`, the native part for PDF files in `modules/pdf-text/`.

## How it works

1. The chosen file is copied to the app's own folder (`reader/<id>/original`). The original is never changed.
2. An importer turns it into blocks: paragraphs, headings, list items, quotes, pictures and notices. Every block has a fixed id, a direction, and a note of where it came from.
3. The user sees a preview with warnings. Only then is everything saved, in one database transaction. Cancelling removes the copy; copies left by a crash are removed later.
4. The reader shows blocks from the database in a WebView, page by page. It keeps only the text around the page loaded, so the length of a text does not matter.

A text belongs to the dictionary that was selected when it was imported, and its words are saved there. Deleting a text does not delete the words.

### The page

`page/page.ts` is a fixed page written by the app. Text from files is only ever inserted as text, never as HTML. A Content Security Policy forbids every connection and every script but its own; navigation is blocked. `page/bridge.ts` checks each message from the page before it is used.

Turning pages:

- Swipe. The next page comes from the left in a Hebrew text and from the right in an English one.
- Volume up is the next page, volume down the previous one. Elsewhere in the app they change the volume.
- The strip above the text opens the menu. The one below shows the page number and a bar that goes to any page.
- Holding a handle of the selection at the top or bottom turns the page, to select across pages.

`page/pagination.ts` divides the text at whole lines, and keeps a heading with the text after it. All chunks are measured one after the other in the background, so the number of pages takes a moment to appear. The place is saved as a word, not as a page, and stays the same in another text size.

The page has its own selection instead of the one of Android, which cannot be limited to whole words and brings its own menu.

### Words from the dictionary

Words that are in the dictionary of the text have another color, wherever they were added (`saved-words.ts`). Niqqud and case do not matter. A form with a prefix, such as הכלב for כלב, is another word.

### Niqqud

Niqqud is saved for one occurrence of a word: document, block, number of the word, and the word itself. The text stays as it was. If the letters that come back from the model differ from the text, nothing is added. The button removes niqqud when all selected words that can have it do have it; otherwise it adds what is missing. Words with niqqud in the file are never changed.

## Formats and limits

| | Supported | Refused or left out |
|---|---|---|
| TXT | UTF-8, up to 10 MB. Lines broken at a fixed width are joined. | Other encodings, binary files |
| Markdown | `.md` and `.markdown`, like TXT: headings, lists, quotes, bold, italic. The name decides, since the content looks like any text. | Pictures, scripts |
| EPUB | EPUB 2 and 3, up to 50 MB: headings, lists, quotes, bold, italic, pictures (JPEG, PNG, GIF, WebP), `dir` and `lang` | DRM, unsafe paths, and archives that unpack to too much are refused. Scripts, forms, video, tables as grids, and links are left out. |
| PDF | Up to 300 MB and 2000 pages at a time, with a choice of pages | Passwords are refused. Pictures and sideways text are left out. |

## Opening files from other apps

Android offers Shanen for PDF, TXT, EPUB, Markdown, JSON and ZIP files. `src/features/open/` looks at the content and shows the right screen: import of a text, of a dictionary, or a backup. Nothing is added before it is confirmed. Only files of other apps are accepted. When Android restarts the app with an old request, `OpenedFiles` in `modules/app-support/` drops it.

## Text from PDF files

PDFium gives the characters with their positions, but not in a reliable order. `pdf/layout.ts` puts them into words, lines, columns and paragraphs by position, and orders each line by the direction of its letters.

From the fixtures in `__tests__/fixtures/` (made with Chrome and with macOS):

| As PDFium returns it | In the app |
|---|---|
| כהן) אבא, אמא ושני ילדים( לירושלים. (Chrome) | כהן (אבא, אמא ושני ילדים) לירושלים. |
| השיר Submarine Yellow של Beatles The | השיר Yellow Submarine של The Beatles |
| בכביש מספר .1 | בכביש מספר 1. |
| אָכְולּ פָלָפאֶל (Chrome) | אָכְלוּ פָלָאפֶל |
| בָּעֶרֶ ב, ו ְשָׁתוּ (macOS) | בָּעֶרֶב, וְשָׁתוּ |

Repeated headers, footers and page numbers are removed when they appear on several pages, which the preview says. In a file of a few pages some can remain. Columns and tables get a warning, as their order is a guess. A page without text gets a notice in the text and can be recognized.

## Recognition of scanned pages

| | |
|---|---|
| Engine | [Tesseract](https://github.com/tesseract-ocr/tesseract) 5, through [Tesseract4Android](https://github.com/adaptech-cz/Tesseract4Android) 4.9.0, Apache 2.0 |
| Files | `heb` and `eng` from [tessdata_best](https://github.com/tesseract-ocr/tessdata_best), Apache 2.0, at a fixed revision, checked by SHA-256 |
| Download | 19 MB, on request; kept out of Android backups |

One page is recognized at a time. The result is a draft: it is shown next to the picture of the page, can be corrected, and becomes part of the text only when it is accepted. A page can also be left out. Replacing text that was accepted before asks first; niqqud on it is kept in the database as unresolved but not shown, because its words may be gone.

### Accuracy

Measured on an emulator, against the known text of the pages. The scans were made from PDF files: rendered as pictures, turned a little, blurred, and covered with noise. **Real scans of old or damaged books will be worse.** Vowel points are not counted.

| Page | Languages | Wrong characters | Wrong words |
|---|---|---:|---:|
| Hebrew, 200 dpi | both | 2.9% | 3.8% |
| Hebrew, 150 dpi, noisier | both | 2.5% | 3.8% |
| Hebrew essay, 200 dpi, page 1 | both | 3.6% | 8.2% |
| | only Hebrew | 0.8% | 4.5% |
| Hebrew essay, 200 dpi, page 2 | both | 1.8% | 6.5% |
| | only Hebrew | 0.9% | 5.2% |
| English in one column, 200 dpi, 84 characters | both | 2.4% | 5.9% |
| English with two columns, 200 dpi | both | 22.8% | 28.2% |
| Hebrew, 110 dpi, hardly readable | both | nothing recognized | |

- With both languages, some Hebrew words come out as Latin letters. The app says to choose one language when the page has only one.
- In the English page the letters were right, but the two narrow columns were read as one. The confidence was 96% all the same: it is about letters, not their order.
- Vocalized Hebrew comes out badly.
- `tessdata_fast` (5 MB) was not compared.

Two pages took 4 to 19 seconds on the emulator. The app used at most 458 MB while recognizing. The recognizer is released afterwards.

## Not verified

- A real phone: speed, memory, and how the handles feel under a finger.
- Real scanned books, and photos of pages.
- TalkBack. The labels are there, but words are selected by touch or with a keyboard.
