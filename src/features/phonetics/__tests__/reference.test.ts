import { analyze } from '../analysis';
import { applyPrediction, prepareText } from '../model';
import { pronounce } from '../phonemizer';
import reference from '../reference.json';
import randomWords from './random-words.json';

// Made with the original Python packages (phonikud 0.4.1, phonikud-onnx 1.0.6); see
// docs/phonetics.md. The predictions are the model's own, so this checks everything around it.
describe.each(reference)('$group: $text', ({ text, ids, marked, ipa, ...prediction }) => {
  const prepared = prepareText(text);

  it('has the same tokens', () => expect(prepared.ids).toEqual(ids));

  it('has the same marks', () => {
    const units = applyPrediction(prepared, prediction);
    expect(units.map(({ char, marks }) => char + marks).join('')).toBe(marked);
  });

  it('has the same IPA', () => {
    // The reference drops most punctuation, some of the spaces, and letters that are not IPA.
    const sounds = analyze(text, prepared, prediction).words.map((word) => word.ipa).join('');
    const foreign = /pizza|^afe /g;
    expect(sounds).toBe(ipa.replace(foreign, '').replace(/[\s.,!?]/g, ''));
  });
});

it('pronounces random letters and marks like the reference', () => {
  for (const [word, ipa] of randomWords) expect([word, pronounce(word).ipa]).toEqual([word, ipa]);
});
