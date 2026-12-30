import { expect, test } from 'bun:test';
import './catalog.ts';
import { FOODS } from './foods.ts';
import { grams, unclearForms } from './weights.ts';

const table = { name: 'testfood', aisle: 'none', density: { chopped: 0.5, sliced: 0.25 }, weights: { medium: 110, large: 150, clove: 3 } };

const onion = { ...FOODS.onion };
Object.assign(FOODS.onion!, { density: table.density, weights: table.weights });
const o = (qty: string, note?: string, also?: string | string[]) => {
  const r = grams({ qty, item: 'onion', note, also });
  return r && [Math.round(r.low), Math.round(r.high), r.from];
};

test('grams', () => {
  expect(o('1 cup')).toEqual([118, 118, 'table']);
  expect(o('1 cup', 'thinly sliced')).toEqual([59, 59, 'table']);
  expect(o('2 large')).toEqual([300, 300, 'table']);
  expect(o('1 or 2')).toEqual([110, 220, 'table']);
  expect(o('1 small clove')).toEqual([3, 3, 'table']);
  expect(o('2 cups', undefined, '150 g')).toEqual([150, 150, 'recipe']);
  expect(o('1', undefined, ['3 pounds 12 ounces'])).toEqual([1701, 1701, 'recipe']);
  expect(o('1 1/2 to 2 pounds')).toEqual([680, 907, 'recipe']);
  expect(o('2 (15-ounce) cans')).toEqual([851, 851, 'recipe']);
  expect(o('1 cup + 1 large')).toEqual([268, 268, 'table']);
  expect(o('1 sprig')).toBeUndefined();
  expect(unclearForms({ qty: '1 cup', item: 'onion' })).toEqual(['chopped', 'sliced']);
  expect(unclearForms({ qty: '1 cup', item: 'onion', note: 'finely chopped' })).toEqual([]);
  expect(unclearForms({ qty: '2 large', item: 'onion' })).toEqual([]);
  Object.assign(FOODS, { onion });
});
