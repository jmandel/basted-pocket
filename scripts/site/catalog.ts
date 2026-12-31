/** Reads the food catalog when the site is built or a script runs. */
import { readFileSync } from 'fs';
import { loadFoods } from './foods.ts';

loadFoods(JSON.parse(readFileSync('config/foods.json', 'utf8')));
