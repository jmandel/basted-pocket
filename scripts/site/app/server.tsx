/** Draws pages as HTML when the site is built. The browser then takes over the same components. */
import { renderToString } from 'react-dom/server';
import type { PageData } from './client.tsx';
import { Home } from './Home.tsx';
import { Ingredients } from './Ingredients.tsx';
import { RecipePage } from './Recipe.tsx';

export const draw = (data: PageData) => renderToString('recipe' in data ? <RecipePage data={data.recipe} /> : 'home' in data ? <Home data={data.home} /> : <Ingredients data={data.ingredients} />);
