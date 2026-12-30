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

const byName = new Map(Object.entries(FOODS).flatMap(([key, f]) => [f.name, f.plural, ...(f.aka ?? [])].filter(n => n !== undefined).map(n => [n.toLowerCase(), key] as const)));

/** The key of the food an ingredient's `item` names, or undefined if the catalog does not have it. */
export const findFood = (item: string): string | undefined => byName.get(item.toLowerCase());

/** The food's key followed by every broader food above it. */
export function lineage(key: string): string[] {
  const keys: string[] = [];
  for (let k: string | undefined = key; k && FOODS[k] && !keys.includes(k); k = FOODS[k]!.kind) keys.push(k);
  return keys;
}
