# Backup and restore

*Dictionaries → Backup and restore* saves everything in the app to one file, or replaces everything by such a file. This is not the [dictionary file](dictionary-format.md), which holds the words of one dictionary and adds to what is there. The code is in `src/features/backup/`, `src/db/swap.ts` and `modules/backup-archive/`.

## What is in it

| In the backup | Not in the backup |
|---|---|
| Dictionaries, words, accepted spellings, examples, niqqud, pronunciation | The Google key: it is a part of the app |
| Reviews and due times of all seven modes, sessions and their history | Downloaded models: download them again |
| Texts in the reader with original files, pictures, places and niqqud | Half-finished downloads, temporary files, logs |
| Texts of videos with corrections, their thumbnails, links and origins | The videos themselves, which the app does not have |
| Spoken words, settings, reminders | |

- **It is not encrypted.** Whoever has the file can read it.
- Copies of videos from earlier versions of the app are in it, and can be left out.
- Links to files on another phone do not work after a restore. Set the origin of those videos again.
- A file that was already gone is listed as missing instead of failing the backup.
- Android's own backup is turned off (`allowBackup: false`), so nothing goes to a Google account.

## Restore

A restore replaces everything; nothing is merged. In this order:

1. The list of contents is read and checked, and the counts are shown. Nothing has been copied yet.
2. After a confirmation the archive is copied into a separate folder. Every file must be in the list, with the right size and SHA-256.
3. The database is checked: SQLite's integrity check, no triggers or views, known migrations only. It is brought up to date, and must then have exactly the tables of this version, valid references, the counts from the list, and no file name that leaves its folder.
4. Only now a marker is written, the present data is moved aside and the new data takes its place. If the app is closed at any point, the next start finishes the job.
5. The database is opened. If that fails, the earlier data comes back. Otherwise it is deleted.

Until step 4, cancelling or an error leaves everything as it was. There must be room for the backup next to the present data.

A backup from an older version of the app is brought up to date. One from a newer version is refused.

## Format

A ZIP file. The first entry is `manifest.json`; the others are exactly the files it lists.

```
manifest.json            format, version, appVersion, createdAt, counts, includesMedia, missing, files
db/learning.db           a copy made with VACUUM INTO
files/reader/<id>/…      original document and pictures
files/speech/…           spoken words
files/media/<id>/thumbnail.jpg
files/media/<id>/original     only from earlier versions of the app
```

`files` holds `name`, `bytes` and `sha256` of each file. Raise `FORMAT_VERSION` in `manifest.ts` when an older version of the app could not restore the archive any more. A new table needs nothing here; a new folder of files has to be added to `contents.ts`, `manifest.ts` and `swap.ts`.
