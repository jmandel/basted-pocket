import { expect, test } from 'bun:test';
import './catalog.ts';
import { loadEntries } from './data.ts';
import { learnTags, suggestTags } from './tagModel.ts';

const { model, scores } = learnTags(loadEntries());
const ticked = (title: string, ingredients: string[], host = 'example.com') => suggestTags(model, { title, ingredients, host }).filter(s => s.sure).map(s => s.tag);

test('ticks what is plain, and nothing plainly wrong', () => {
  expect(ticked('Miso Salmon', ['4 salmon fillets', '2 tablespoons white miso'])).toContain('fish');
  const cake = ticked('Lemon Olive Oil Cake', ['2 cups all-purpose flour', '1 cup sugar', '3 eggs', '1 cup olive oil']);
  expect(cake).toContain('dessert');
  expect(cake).not.toContain('dinner');
  expect(ticked('Udon With Mushrooms and Soy Butter', ['1 pound udon noodles', '2 tablespoons soy sauce', '8 ounces shiitake mushrooms'])).not.toContain('fish');
});

test('a recipe with meat or fish is never offered as vegetarian', () => {
  for (const meat of ['1 pound ground chicken', '4 salmon fillets', '2 slices bacon']) {
    expect(suggestTags(model, { title: 'Lentil Soup', ingredients: ['1 cup lentils', '2 carrots', meat], host: 'example.com' }).map(s => s.tag)).not.toContain('veg');
  }
});

test('tags ticked by themselves are right most of the time on recipes the model has not seen', () => {
  const sum = (of: 'right' | 'wrong') => scores.reduce((n, s) => n + s[of], 0);
  expect(sum('right') / (sum('right') + sum('wrong'))).toBeGreaterThan(0.85);
  expect(sum('right')).toBeGreaterThan(400);
});

test('tried-and-true is for you to say', () => expect(Object.keys(model.tags)).not.toContain('tried-and-true'));
