import { fileModel, getTextSource, hasTimes, SOURCE_LABELS, youTubeModel } from '../text-source';

const labelOf = (model: string | null, status: 'none' | 'partial' | 'done' = 'done') => {
  const source = getTextSource({ status, model });
  return source && SOURCE_LABELS[source];
};

it('tells apart what a person wrote and what a machine heard', () => {
  expect(labelOf(youTubeModel('iw', false))).toBe('Imported');
  expect(labelOf(youTubeModel('iw', true))).toBe('YouTube generated');
  expect([fileModel(true), fileModel(false)].map((model) => labelOf(model))).toEqual(['Imported', 'Imported']);
  expect(labelOf(null, 'none')).toBeNull();
});

it('keeps the label of texts that earlier versions of the app wrote', () => {
  expect([labelOf('ivrit-turbo-1'), labelOf('ivrit-turbo-1', 'partial')]).toEqual(['Generated', 'Generated']);
});

it('knows that plain text has no times', () => {
  expect([fileModel(true), fileModel(false), youTubeModel('en', true)].map((model) => hasTimes({ model }))).toEqual([true, false, true]);
});
