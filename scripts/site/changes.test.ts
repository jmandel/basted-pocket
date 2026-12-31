import { expect, test } from 'bun:test';
import './catalog.ts';
import { applyFindings, type Finding, type Recipe } from './model.ts';

const recipe: Recipe = {
  name: 'Soup',
  equipment: [{ item: 'pot', qty: '1' }],
  steps: [{ id: 'a', title: 'Cook the onion', instruction: 'Heat the oil. Add the onion.', ingredients: [{ qty: '1', item: 'onion' }] }],
};
const swap = (to: string, extra: Finding['change'] = []): Finding => ({ says: to, tried: [1], change: [{ step: 'a', replace: ['Add the onion', `Add the ${to}`] }, { step: 'a', item: 'onion', set: { item: to } }, ...extra] });

test('two findings that clash: the second is left out whole', () => {
  const { recipe: now, failed } = applyFindings(recipe, [swap('leek'), swap('shallot')]);
  expect(now.steps[0]!.ingredients).toEqual([{ qty: '1', item: 'leek' }]);
  expect(now.steps[0]!.instruction).toBe('Heat the oil. Add the leek.');
  expect(failed.map(f => f.says)).toEqual(['shallot']);
});

test('two findings that each change the pans are put together', () => {
  const pans = (...items: string[]): Finding => ({ says: items.join(), tried: [1], change: [{ recipe: { equipment: items.map(item => ({ item, qty: '1' })) } }] });
  expect(applyFindings(recipe, [pans('wok'), pans('pot', 'blender')]).recipe.equipment!.map(t => t.item)).toEqual(['wok', 'blender']);
});
