import { expect, test } from 'bun:test';
import { addAmounts, readAmount, scaleAmount } from './amount.ts';

const cases: Array<[string, number, string]> = [
  ['1 1/2 cups', 2, '3 cups'], ['1/3 cup', 2, '⅔ cup'], ['1/3 cup', 0.5, '2 tablespoons plus 2 teaspoons'], ['4 tablespoons', 2, '½ cup'],
  ['7 tablespoons', 2, '¾ cup plus 2 tablespoons'], ['1 1/2 teaspoons', 2, '1 tablespoon'], ['2 1/2 teaspoons', 2, '1 tablespoon plus 2 teaspoons'],
  ['1 1/4 teaspoons', 0.5, '½ teaspoon plus ⅛ teaspoon'], ['1/4 teaspoon', 0.5, '⅛ teaspoon'], ['3/4 teaspoon', 0.5, '¼ teaspoon plus ⅛ teaspoon'],
  ['1 cup plus 2 tablespoons', 2, '2¼ cups'], ['3 pounds 12 ounces', 2, '7 pounds 8 ounces'], ['3 pounds 8 ounces', 2, '7 pounds'],
  ['5 to 8 cups', 2, '10 to 16 cups'], ['1 or 2', 2, '2 or 4'], ['1 (15-ounce) can', 2, '2 (15-ounce) cans'], ['1 (14- to 18-ounce) package', 3, '3 (14- to 18-ounce) packages'],
  ['1 small clove', 2, '2 small cloves'], ['2 large', 0.5, '1 large'], ['1 leaf', 2, '2 leaves'], ['about 6 pounds', 2, 'about 12 pounds'], ['1.7 kg', 2, '3.4 kg'],
  ['2 liters', 0.5, '1 liter'], ['80 g', 2, '160 g'], ['a few drops', 2, 'a few drops'], ['1 scant pinch', 2, '2 scant pinches'], ['heaping 1/2 cup', 2, 'heaping 1 cup'],
  ['3', 0.5, '1½'], ['3 tablespoons + 1 (15-ounce) can', 2, '6 tablespoons + 2 (15-ounce) cans'], ['12 ounces', 2, '24 ounces'],
];
for (const [text, factor, want] of cases) test(`${factor} × ${text}`, () => expect(scaleAmount(text, factor)).toBe(want));

test('unchanged at 1×', () => {
  for (const [text] of cases) expect(scaleAmount(text, 1).replace(/[½¼¾⅓⅔]/g, '').trim().replace(/  /, ' ')).toBe(text.replace(/ ?\d\/\d/g, '').trim());
});
test('not amounts', () => {
  for (const s of ['to taste', 'half', '2 slit', '1 1-inch', 'a pinch of', '', '3 eggs']) expect(readAmount(s)).toBeUndefined();
});
test('adding', () => {
  expect(addAmounts('1 teaspoon', '1/4 teaspoon')).toBe('1¼ teaspoons');
  expect(addAmounts('1 to 2 tablespoons', '1 to 2 tablespoons')).toBe('2 to 4 tablespoons');
  expect(addAmounts('1 to 2 cups', '1 cup')).toBe('2 to 3 cups');
  expect(addAmounts('80 g', '45 g')).toBe('125 g');
  expect(addAmounts('1 cup', '2 tablespoons')).toBe('1 cup + 2 tablespoons');
  expect(addAmounts('1 (15-ounce) can', '1 (28-ounce) can')).toBe('1 (15-ounce) can + 1 (28-ounce) can');
  expect(addAmounts('2', '1')).toBe('3');
});
