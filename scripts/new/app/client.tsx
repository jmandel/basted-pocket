/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import { hydrateRoot } from 'react-dom/client';
import { loadFoods } from '../foods.ts';
import { Home, type HomeData } from './Home.tsx';
import { Ingredients, type IngredientsData } from './Ingredients.tsx';
import { RecipePage, type RecipeData } from './Recipe.tsx';

export type PageData = { home: HomeData } | { ingredients: IngredientsData } | { recipe: RecipeData };

const data = JSON.parse(document.getElementById('data')!.textContent!) as PageData;
if ('recipe' in data) loadFoods(data.recipe.foods);
hydrateRoot(document.getElementById('app')!, 'recipe' in data ? <RecipePage data={data.recipe} /> : 'home' in data ? <Home data={data.home} /> : <Ingredients data={data.ingredients} />);

// Pages, photos and scripts already seen open again without a connection.
if ('serviceWorker' in navigator && location.protocol === 'https:') addEventListener('load', () => void navigator.serviceWorker.register('sw.js'));
