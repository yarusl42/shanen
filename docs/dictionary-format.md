# Dictionary file format

The app exports and imports one dictionary as a UTF-8 JSON file. The code is in `src/features/transfer/format.ts`.

```json
{
  "format": "hebrew-english-dictionary",
  "schemaVersion": 1,
  "exportedAt": "2026-12-24T20:00:00.000Z",
  "dictionaryName": "My dictionary",
  "entries": [
    {
      "hebrew": "סֵפֶר",
      "english": "book",
      "exampleHebrew": "קראתי ספר.",
      "exampleEnglish": "I read a book."
    }
  ]
}
```

| Field | Required | Meaning |
|---|---|---|
| `format` | yes | Always `hebrew-english-dictionary` |
| `schemaVersion` | yes | `1`. Files with any other version are rejected |
| `exportedAt` | no | ISO 8601 time in UTC; not used by the import |
| `dictionaryName` | no | For information. Import always adds to the active dictionary |
| `entries` | yes | Up to 20,000 entries, oldest first |
| `entries[].hebrew`, `english` | yes | Text with at least one visible character |
| `entries[].exampleHebrew`, `exampleEnglish` | no | Left out when there is no example |
| `entries[].niqqud`, `phonetic` | no | The user's own niqqud and Latin pronunciation of `hebrew`. Generated ones are left out, since they can be generated again. Versions before stage 07 ignore both |

Text keeps its original spelling, including niqqud. The import trims surrounding whitespace, ignores unknown fields, and accepts files up to 10 MB with up to 10,000 characters per text. Internal ids, dates of single entries and settings are not exported.

Raise `schemaVersion` for any change that an older version of the app would misread.
