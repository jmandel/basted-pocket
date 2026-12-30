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
  /** Grams per milliliter. By form when that matters, the usual form first: { "chopped": 0.68, "sliced": 0.49 }. */
  density?: number | Record<string, number>;
  /** Grams of one, by size or by unit: { "medium": 110, "large": 150 }, { "clove": 3 }. The first is used when none is named. */
  weights?: Record<string, number>;
  /** Where density and weights come from, such as "USDA 170000". */
  weighed?: string;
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

const patterns = [...byName].map(([name, key]) => ({ key, name, find: new RegExp(`(?<![a-z-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:e?s)?(?![a-z])`) })).sort((a, b) => b.name.length - a.name.length);

/** Foods named in a scraped ingredient line, longest names first, so "cream cheese" is not cream. */
export function foodsIn(line: string): string[] {
  let rest = plain(line);
  const found: Array<{ key: string; at: number }> = [];
  for (const { key, find } of patterns) {
    const m = rest.match(find);
    if (!m) continue;
    found.push({ key, at: m.index! });
    rest = rest.replace(find, x => ' '.repeat(x.length));
  }
  return found.sort((a, b) => a.at - b.at).map(f => f.key);
}

/** The food's key followed by every broader food above it. */
export function lineage(key: string): string[] {
  const keys: string[] = [];
  for (let k: string | undefined = key; k && FOODS[k] && !keys.includes(k); k = FOODS[k]!.kind) keys.push(k);
  return keys;
}
