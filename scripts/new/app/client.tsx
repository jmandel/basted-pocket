/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import { hydrateRoot } from 'react-dom/client';
import { loadFoods } from '../foods.ts';
import { Home } from './Home.tsx';
import { RecipePage, type RecipeData } from './Recipe.tsx';
import type { Card } from './search.ts';

const data = JSON.parse(document.getElementById('data')!.textContent!) as { cards: Card[] } | { recipe: RecipeData };
if ('recipe' in data) loadFoods(data.recipe.foods);
hydrateRoot(document.getElementById('app')!, 'recipe' in data ? <RecipePage data={data.recipe} /> : <Home cards={data.cards} />);
