import { expect, test } from 'bun:test';
import { addAmounts, measurable, scaleText, scaleYield } from './scale.ts';

const cases: Array<[string, number, string]> = [
  ['1 cup/126 grams all-purpose flour', 2, '2 cups/252 grams all-purpose flour'],
  ['1 1/2 cups plus 2 tablespoons/320 grams granulated sugar', 2, '3 cups plus 4 tablespoons/640 grams granulated sugar'],
  ['1 (13-ounce) can unsweetened coconut milk', 2, '2 (13-ounce) can unsweetened coconut milk'],
  ['4 (6-ounce) fish fillets', 0.5, '2 (6-ounce) fish fillets'],
  ['1 whole (1½- to 2-pound) salmon fillet', 2, '2 whole (1½- to 2-pound) salmon fillet'],
  ['12 ounces heavy cream (1 1/2 cups; 355ml), plus more', 2, '24 ounces heavy cream (3 cups; 710ml), plus more'],
  ['2 pounds squash, cut into 2-inch pieces (about 5 loose cups)', 2, '4 pounds squash, cut into 2-inch pieces (about 10 loose cups)'],
  ['1/4 to 1/2 teaspoon crushed red pepper', 2, '½ to 1 teaspoon crushed red pepper'],
  ['4 carrots peeled and each cut at an angle into 2 or 3 large chunks (450g)', 2, '8 carrots peeled and each cut at an angle into 2 or 3 large chunks (900g)'],
  ['1 ½l chicken stock', 2, '3l chicken stock'],
  ['0.5tsp fennel seeds', 2, '1tsp fennel seeds'],
  ['1.33-1.5tbsp (5g) chopped parsley', 2, '2.7-3tbsp (10g) chopped parsley'],
  ['One 14-ounce can chickpeas', 2, '2 14-ounce can chickpeas'],
  ['Juice of 1 lemon', 2, 'Juice of 2 lemon'],
  ['Kosher salt', 3, 'Kosher salt'],
  ['1 small clove garlic', 2, '2 small cloves garlic'],
  ['or 5 teaspoons black lime powder', 2, 'or 10 teaspoons black lime powder'],
  ['about 1 cup', 2, 'about 2 cups'],
  ['a third', 2, 'a third'],
  ['a few drops', 2, 'a few drops'],
  ['a pinch', 2, '2 pinches'],
  ['half', 2, 'half'],
  ['1 (15-ounce) can', 2, '2 (15-ounce) can'],
  ['1 head garlic, top 1/2 inch of the bulbs removed', 2, '2 heads garlic, top 1/2 inch of the bulbs removed'],
  ['75g feta cut into 2cm cubes', 2, '150g feta cut into 2cm cubes'],
  ['2 cups flour', 0.5, '1 cup flour'],
  ['⅓ cup canola oil', 0.5, '⅙ cup canola oil'],
];
for (const [line, factor, want] of cases) test(`${factor} × ${line}`, () => expect(scaleText(line, factor)).toBe(want));

test('yield', () => {
  expect(scaleYield('Serves 4 to 6', 2)).toBe('Serves 8 to 12');
  expect(scaleYield('8 to 10 servings (about 4 quarts)', 0.5)).toBe('4 to 5 servings (about 2 quarts)');
  expect(scaleYield('One 9-inch loaf', 2)).toBe('One 9-inch loaf');
});

test('adding amounts', () => {
  expect(addAmounts('1 teaspoon', '1/4 teaspoon')).toBe('1¼ teaspoons');
  expect(addAmounts('2 cups', '1/2 cup')).toBe('2½ cups');
  expect(addAmounts('80 g', '45 g')).toBe('125 g');
  expect(addAmounts('1 cup', '2 tablespoons')).toBe('1 cup + 2 tablespoons');
  expect(addAmounts('2', '1')).toBe('3');
  expect(addAmounts('1 to 2 tablespoons', '1 to 2 tablespoons')).toBe('2 to 4 tablespoons');
  expect(addAmounts('1 to 2 cups', '1 cup')).toBe('2 to 3 cups');
  expect(addAmounts('2 tablespoons plus 1 teaspoon', '1 teaspoon')).toBe('2 tablespoons plus 1 teaspoon + 1 teaspoon');
});

test('amounts people can measure', () => {
  const at = (s: string, f: number) => measurable(scaleText(s, f));
  expect(at('4 tablespoons', 2)).toBe('½ cup');
  expect(at('1 1/2 teaspoons', 2)).toBe('1 tablespoon');
  expect(at('2 1/2 teaspoons', 2)).toBe('1 tablespoon + 2 teaspoons');
  expect(at('1/3 cup', 0.5)).toBe('2 tablespoons + 2 teaspoons');
  expect(at('1 1/4 teaspoons', 0.5)).toBe('½ teaspoon + ⅛ teaspoon');
  expect(at('1/3 cup', 2)).toBe('⅔ cup');
  expect(at('1 cup', 3)).toBe('3 cups');
  expect(at('1/4 teaspoon', 0.5)).toBe('⅛ teaspoon');
  expect(at('5 to 8 cups', 2)).toBe('10 to 16 cups');
  expect(at('1 small clove', 2)).toBe('2 small cloves');
});
