# Example sentences

The app writes a short Hebrew example for a word on the phone, when the user asks for it. No text leaves the device. The code is in `src/features/examples/`.

## Model

| | |
|---|---|
| Model | [DictaLM 3.0 1.7B Instruct](https://huggingface.co/dicta-il/DictaLM-3.0-1.7B-Instruct) by Dicta, Apache 2.0 |
| File | `dictalm-3.0-1.7b-instruct-q4_k_m.gguf` from [EMD123](https://huggingface.co/EMD123/DictaLM-3.0-1.7B-Instruct-Q4_K_M-GGUF), at a fixed revision |
| Size | 1,107,404,704 bytes |
| SHA-256 | `68998faec0aee53a93ba116dd0a89e9857092a3e693578aff52502148a3d6707` |
| Runs with | [llama.rn](https://github.com/mybigday/llama.rn) 0.13.1 (llama.cpp), on 4 CPU threads |

Dicta publishes GGUF files only for the Thinking model, so this is a community conversion, made with ggml.ai's GGUF-my-repo. Another one (Aminadaven) lacks 96 tokenizer merges and was not used.

- `modules/example-model/` downloads the file on request, continues an interrupted download, checks the hash, and keeps the file out of Android backups. It is not in the APK.
- The model is loaded for the first sentence, and released after a minute without use or when the app goes to the background. One sentence is written at a time.
- While writing, the app takes about 1.7 GB of memory, and about 170 MB after the model is released. With a memory-mapped file it took 2.5 GB, because llama.cpp also keeps a copy of the weights arranged for the CPU.
- npm downloads the native libraries of llama.rn, about 490 MB, when it is installed. 1.3 GB of the unpacked files are for iOS and unused here.

## From word to sentence

1. The model writes an English sentence with the given meaning, and then the same in Hebrew. In a comparison on 80 words, this kept to the right meaning more often than asking for Hebrew alone. The English one is thrown away.
2. A grammar limits the output to those two lines: one Hebrew sentence of 3 to 14 words.
3. `parseSentence` refuses anything else, such as output that was cut off. The app then tries again, up to three times.
4. It also tries again when it does not find the word or a form of it, or when most words of the sentence are from the given context. After such a repeat it asks without the context, by the meaning alone. This check compares letters and can miss irregular forms, so after three times the sentence is still offered, with a warning.
5. ML Kit translates the sentence, when its model is downloaded.

A word or meaning in the prompt cannot end its turn or change the grammar: `buildPrompt` removes the characters for that.

`service.generate(hebrew, english, { context, signal })` also takes the text around a word, for the [reader](reader.md). The word dialog does not use it.

`vocabulary.example_origin` tells generated examples from the user's own. Editing a generated one makes it the user's own. The app asks before it replaces the user's own, and never writes examples unasked.

## Quality

Measured on a Mac with the app's prompt and the file above, on 95 words that were not used to write the prompt:

- 82 used the word at the first attempt, and 91 within three.
- No output had a wrong format.
- About three in four sentences are good as they are. **This was judged by an AI, not by a Hebrew speaker.** The others have a wrong meaning (*society* became a company), a grammar or spelling mistake (החליטתי), or odd wording.

Slang, idioms and the rarer meaning of a word go wrong most often. Every generated example is marked as such in the dialog until it is edited.

### For review by a Hebrew speaker

60 of those sentences, unedited:

| Word | Meaning | Sentence | Good? |
|---|---|---|---|
| להחליט | to decide | החלטתי ללכת לפארק. | |
| ריח | smell | ריח הספרים העתיקים היה משכר. | |
| נעליים | shoes | קניית נעליים נעשתה אתמול. | |
| לאחר | to be late | הגעתי באיחור לפגישה. | |
| מאחר | he is late | הוא בא מאוחר לפגישה. | |
| אחר | other, different | האפשרות האחרת הייתה זולה יותר. | |
| סבלנות | patience | אני צריכה להפגין סבלנות רבה יותר עם ילדיי. | |
| שעון | watch, clock | אני תמיד בודק את השעה על השעון שלי. | |
| חם | hot | האוויר היה כל כך חם שלא יכולתי לעמוד בזה. | |
| לבשל | to cook | החליטתי לבשל ארוחה טעימה הערב. | |
| בישלתי | I cooked | בישלתי ארוחה טעימה לארוחת הערב. | |
| מורה | teacher | פגשתי מורה שהשפיע עליי. | |
| חבר | friend | יש לי חבר טוב שעזר לי עם שיעורי הבית. | |
| חברה | company | הצטרפתי לחברה כדי לעזור עם הפרויקט. | |
| חברה | friend (female) | פגשתי חברה חדשה בחתונה. | |
| חברה | society | החברה מרחיבה את השירותים שלה. | |
| מלח | salt | הוספתי מלח למרק. | |
| מלח | sailor | היא הייתה מלח לפני שהפכה לרופאה. | |
| שיר | song | אני אוהב להקשיב למוזיקה, בעיקר לשירים. | |
| שיר | poem | המשורר כתב שיר יפה על הירח. | |
| ירוק | green | הגן מלא בצמחייה ירוקה. | |
| דג | fish | אני אוהבת לאכול דג לארוחת ערב. | |
| אורז | rice | אני אוהב לאכול אורז עם הספגטי האהוב עליי. | |
| אורז | he packs | הוא אורז את המזוודות לפני שעזב. | |
| דרך | way, road | הדרך הטובה ביותר לנסוע היא ברכב. | |
| דרך | through | הלכתי דרך העיר רגלית. | |
| לשמור | to keep | אני רוצה לשמור על הטלפון שלי טעון. | |
| הרגשה | feeling | יש לי הרגשה רעה לגבי הפגישה הזו. | |
| להרגיש | to feel | הרגשתי קצת עייף אחרי הנסיעה הארוכה. | |
| שמח | happy | אני מאוד שמח עם הפרויקט החדש. | |
| עצוב | sad | החדשות היו עצובות מאוד. | |
| לפני | before | הלכתי לפארק לפני שעזבתי את הבית. | |
| אחרי | after | אתקשר אליך אחרי שאסיים את העבודה. | |
| בגלל | because of | הייתי מאחר בגלל התנועה. | |
| כבר | already | כבר סיימתי את שיעורי הבית שלי. | |
| עדיין | still, yet | אני עדיין צריכה לסיים את הדו"ח. | |
| בערך | approximately | הפגישה התקיימה בערך בשתיים. | |
| לפחות | at least | ניסיתי, אבל לא הצלחתי לפחות. | |
| חוץ מזה | besides, apart from that | בנוסף, אני גם צריכה לקנות כמה מצרכים. *(word not found)* | |
| מה פתאום | no way, of course not | מה פתאום אתה מדבר? | |
| יום הולדת | birthday | חגגתי את יום ההולדת שלי עם החברים שלי אתמול בלילה. | |
| תחנת אוטובוס | bus stop | מצאתי את תחנת האוטובוס בפינה של הרחוב. | |
| לעשות חיים | to have a great time | היה לנו כיף גדול בחתונה. *(word not found)* | |
| שבר את הלב | he broke (someone's) heart | אהבתה נשברה כשעזב. *(word not found)* | |
| לתת יד | to lend a hand | הציעו לי לתת יד עם הקניות. | |
| עלה על דעתי | it occurred to me | עלה על דעתי שצריך להתקשר אליך קודם. | |
| רופאה | doctor (female) | הלכתי לרופאה כי הרגשתי חולה. | |
| מכתב | letter (mail) | שלחתי מכתב לחבר. | |
| אות | letter (alphabet) | האלפבית הוא סדרה של אותיות. *(word not found)* | |
| רכבת | train | נסעתי ברכבת לעיר. | |
| לנסוע | to travel, go by vehicle | החלטנו לנסוע ברכבת. | |
| נסענו | we traveled | נסענו לפסגות בשבוע שעבר. | |
| פגישה | meeting | נפגשנו כדי לדון בפרויקט. | |
| חשבון | bill (restaurant) | הזמנתי ארוחה והייתי צריך לשלם את החשבון. | |
| חשבון | account | לי יש הרבה כסף בחשבון. | |
| מחיר | price | מחיר המוצר הוא גבוה מאוד. | |
| הנחה | discount | החנות מציעה הנחה על רכישות בכמויות. | |
| הנחה | assumption | ערכתי הנחה לגבי גילו. | |
| בריא | healthy | אני בריא ותוסס. | |
| לדאוג | to worry | אני דואג לבריאות שלי. | |

## Check on a phone

*Dictionaries → Example sentences → Write sample sentences* writes 12 sentences and shows the time for each, the average, and the time to load the model.

On an emulator on an M1 Mac, a sentence took about 1.5 s after 5 to 6 s of loading, and 6 s after 31 s while the Mac was busy. **No phone has been measured yet.** A phone will be slower.
