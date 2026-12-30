/** Draws pages as HTML when the site is built. The browser then takes over the same components. */
import { renderToString } from 'react-dom/server';
import { Home } from './Home.tsx';
import { RecipePage, type RecipeData } from './Recipe.tsx';
import type { Card } from './search.ts';

export const drawHome = (cards: Card[]) => renderToString(<Home cards={cards} />);
export const drawRecipe = (data: RecipeData) => renderToString(<RecipePage data={data} />);
