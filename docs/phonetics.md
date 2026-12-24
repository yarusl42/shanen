# Niqqud and pronunciation

The app generates niqqud and a Latin spelling of Hebrew text on the phone. Both come from one run of one model. The code is in `src/features/phonetics/` and `modules/hebrew-phonetics/`.

## Pipeline

| Step | Where | Based on |
|---|---|---|
| Text to one token per character | `model.ts` | tokenizer of `dicta-il/dictabert-large-char-menaked` |
| Tokens to vowel points, shin/sin, stress, vocal shva and prefix marks | Kotlin module, ONNX Runtime 1.32.0 | `phonikud-1.0.int8.onnx` |
| Marks to IPA | `phonemizer.ts` | Python package `phonikud` 0.4.1 |
| IPA to Latin letters | `phonemizer.ts` | the app's own spelling, below |

- **Model:** <https://huggingface.co/Phonikud/phonikud-onnx>, revision `b806189f`, 307,844,158 bytes, SHA-256 `113afb58…dd62`. The app downloads exactly this file, on request only, and checks the hash.
- **Licenses:** the ONNX repository says MIT. The Phonikud code and the DictaBERT model it is based on are CC BY 4.0, which requires attribution; the app names both on the model screen.
- **Memory:** the loaded model takes about 500 MB. It is released 30 seconds after the last use.

## Latin spelling

| IPA | Latin | | IPA | Latin |
|---|---|---|---|---|
| ʃ | sh | | j | y |
| χ (ח, כ) | kh | | ʁ | r |
| ts | ts | | ʒ | zh |
| tʃ (צ׳) | ch | | dʒ (ג׳) | j |
| ʔ (א, ע) | `'`, nothing at the start or end of a word | | others | the same letter |

The stressed vowel gets an accent (`shalóm`) in words with more than one vowel. Punctuation, numbers and non-Hebrew words stay as they are; `־` becomes `-`.

## Differences from the reference

- Numbers and dates are not turned into words.
- Maqaf `־` is kept. The reference removes it and joins the words around it.
- Punctuation that the reference drops from its IPA, such as quotation marks, is kept.

## Context

A word alone can be ambiguous. When the example sentence contains the same word (without a prefix), the model reads the whole sentence and the app takes that word from the result.

## Saved forms

Each form is saved with its origin (`generated` or `manual`), the Hebrew text it belongs to and the generator version. When the Hebrew text changes, a generated form is dropped. A manual one is kept but not shown, until the user keeps, changes or replaces it. Generating never replaces a manual form without asking.

## Quality

`reference.json` has 101 words and sentences with the results of the original Python packages. The unit tests check the TypeScript part against it, and against 400 random words. **Check samples** in the app runs the model itself on them on the phone.

Matching the reference does not mean that the Hebrew is right. The model's authors report 85% correct words. Known mistakes in the samples:

| Text | Result | Should be |
|---|---|---|
| אבא, אמא | abá, imá | ába, íma |
| תלמידים | talmidimá | talmidím |
| מה מספר הטלפון | miesapár | mispár |
| הלכתי לספר | lesáper | lasapár |
| לילדים | lieladím | layeladím or liyladím |
| הילדה ילדה בן | niqqud of “girl” (יַלְדָּה) twice | יָלְדָה for “gave birth” |
| הבוקר היה קר | habokér | habóker |
| חלון | khálon | khalón |
| ירושלמי | yerushálmi | yerushalmí |
| שבוע | shavú | shavúa |

**The writing exercise uses these spellings as questions. Read through the samples, and correct the words you train.**

## Writing exercise

The mode “Pronunciation → write Hebrew” shows the saved pronunciation, generated or manual, and asks for the Hebrew spelling.

- **Left out:** words without a current pronunciation, or with one that has letters other than Latin ones. The training screen shows how many.
- **Meaning:** always shown under the pronunciation, since words such as עם and אם sound the same. It does not affect grading. It is hidden when the translation contains Hebrew letters.
- **Does not count:** niqqud, spacing, hyphen or maqaf, sentence punctuation, and the kind of geresh or gershayim character.
- **Counts:** every letter, final forms (ם is not מ), full or defective spelling, and a geresh or gershayim that belongs to the word. Words that only sound the same are wrong.
- **Accepting another spelling:** after a wrong answer in Hebrew, “My spelling is also right” accepts it for this word. The answer then counts as correct, and the attempt keeps its original result with the time of the correction. The list is in the word dialog, where a spelling can be removed. It applies to the current Hebrew text only, and is not part of a dictionary export.
- **Editing a word during a session:** the session keeps the pronunciation and spelling it started with.

## Regenerating the reference

Install `phonikud-onnx==1.0.6`, `phonikud==0.4.1` and `tokenizers<1` in a Python environment. For each text save the token ids, the highest class per token of `nikud_logits` and `shin_logits`, the signs of `additional_logits` as bits, the output of `Phonikud.predict` and of `phonemize(marked, use_expander=False)`. Raise `GENERATOR_VERSION` in `service.ts` when the model, rules or spelling change.
