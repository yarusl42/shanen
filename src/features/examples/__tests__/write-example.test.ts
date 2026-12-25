import { writeExample } from '../write-example';

const signal = new AbortController().signal;

function setup(model: 'ready' | 'missing' = 'ready') {
  const generate = jest.fn(async () => ({ sentence: 'הכלב ישן.', usesWord: true, ms: 1, loadMs: 0 }));
  const translate = jest.fn(async (text: string, _source: string, target: string) => `${target}:${text}`);
  const translation = { translate, getState: () => ({ model, problem: null }) };
  return { generate, translate, translation };
}

it('fills the example and its translation, and leaves the word alone', async () => {
  const { generate, translation } = setup();
  const { fields } = await writeExample({ hebrew: ' כלב ', english: 'dog' }, { generate }, translation, signal);
  expect(generate).toHaveBeenCalledWith('כלב', 'dog', { signal });
  expect(fields).toEqual({ exampleHebrew: 'הכלב ישן.', exampleEnglish: 'en:הכלב ישן.' });
});

it('translates an English word first, so that the example is about Hebrew', async () => {
  const { generate, translation } = setup();
  const { fields } = await writeExample({ hebrew: '', english: 'dog' }, { generate }, translation, signal);
  expect(generate).toHaveBeenCalledWith('he:dog', 'dog', { signal });
  expect(fields.hebrew).toBe('he:dog');
});

it('works without the translation model when there is a Hebrew word', async () => {
  const { generate, translate, translation } = setup('missing');
  const { fields } = await writeExample({ hebrew: 'כלב', english: '' }, { generate }, translation, signal);
  expect(translate).not.toHaveBeenCalled();
  expect(fields).toEqual({ exampleHebrew: 'הכלב ישן.', exampleEnglish: '' });
});

it('keeps the example when only its translation fails', async () => {
  const { generate, translate, translation } = setup();
  translate.mockRejectedValueOnce(new Error('failed'));
  const { fields } = await writeExample({ hebrew: 'כלב', english: 'dog' }, { generate }, translation, signal);
  expect(fields).toEqual({ exampleHebrew: 'הכלב ישן.', exampleEnglish: '' });
});

it('passes on the sentence the word is from', async () => {
  const { generate, translation } = setup();
  await writeExample({ hebrew: 'כלב', english: 'dog' }, { generate }, translation, signal, 'הכלב נבח.');
  expect(generate).toHaveBeenCalledWith('כלב', 'dog', { context: 'הכלב נבח.', signal });
});
