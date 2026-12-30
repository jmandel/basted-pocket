import { readFileSync } from 'fs';

/** What a recipe's ingredient is, kept apart from how the recipe words it. See config/foods.json. */
export interface Food {
  name: string;
  plural?: string;
  /** Key of the broader food this is a kind of: fine-sea-salt is a kind of salt. */
  kind?: string;
  aisle: string;
  aka?: string[];
  contains?: string[];
  /** Usually already in the kitchen. */
  staple?: boolean;
}

export const FOODS: Record<string, Food> = JSON.parse(readFileSync('config/foods.json', 'utf8'));

const plain = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").trim();
const names = (f: Food) => [f.name, f.plural, ...(f.aka ?? [])].filter(n => n !== undefined).map(plain);
const byName = new Map<string, string>();
/** Mistakes in the catalog itself, for `recipes check`. */
export const catalogErrors: string[] = [];
for (const [key, food] of Object.entries(FOODS)) {
  if (food.kind && !FOODS[food.kind]) catalogErrors.push(`"${key}" is a kind of "${food.kind}", which is not in the catalog`);
  for (const name of new Set(names(food))) {
    if (byName.has(name)) catalogErrors.push(`"${name}" names both "${byName.get(name)}" and "${key}"`);
    byName.set(name, key);
  }
}

/** The key of the food an ingredient's `item` names, or undefined if the catalog does not have it. */
export function findFood(item: string): string | undefined {
  const name = plain(item);
  return byName.get(name) ?? byName.get(name.replace(/s$/, '')) ?? byName.get(name.replace(/es$/, '')) ?? byName.get(name.replace(/ies$/, 'y'));
}

/** The food's key followed by every broader food above it. */
export function lineage(key: string): string[] {
  const keys: string[] = [];
  for (let k: string | undefined = key; k && FOODS[k] && !keys.includes(k); k = FOODS[k]!.kind) keys.push(k);
  return keys;
}
