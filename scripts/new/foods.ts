/** What a recipe's ingredient is, kept apart from how the recipe words it. See config/foods.json. */
export interface Food {
  name: string;
  plural?: string;
  /** Key of the food this is a variety of, one that could often stand in for it: kosher salt is a kind of salt. */
  kind?: string;
  /** Key of the food this is a form or a part of, which could not: dried thyme, lemon zest. */
  of?: string;
  /** fresh, dried, canned, frozen, ground, and so on. */
  form?: string;
  /** zest, juice, yolk, and so on. */
  part?: string;
  /** The plain name does not say what to buy, so each recipe has to use one of these: thyme is fresh or dried. There are no defaults. */
  choose?: string[];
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

/** Filled by loadFoods: the whole catalog when building the site, only the foods of one recipe on its page. */
export const FOODS: Record<string, Food> = {};

const plain = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").trim();
const names = (f: Food) => [f.name, f.plural, ...(f.aka ?? [])].filter(n => n !== undefined).map(plain);
const byName = new Map<string, string>();
/** Mistakes in the catalog itself, for `recipes check`. */
export const catalogErrors: string[] = [];
export function loadFoods(foods: Record<string, Food>): void {
  Object.assign(FOODS, foods);
  for (const [key, food] of Object.entries(foods)) {
    for (const other of [food.kind, food.of, ...(food.choose ?? [])]) if (other && !FOODS[other]) catalogErrors.push(`"${key}" refers to "${other}", which is not in the catalog`);
    if (food.kind && food.of) catalogErrors.push(`"${key}" is both a kind of ${food.kind} and a form or part of ${food.of}; keep one`);
    if (food.of && !food.form === !food.part) catalogErrors.push(`"${key}" is of "${food.of}", so it needs either a form or a part`);
    if (food.of && food.form && !FOODS[food.of]?.choose?.includes(key)) catalogErrors.push(`"${key}" is a form of "${food.of}", so "${food.of}" has to list it in choose`);
    if (food.choose && food.choose.length < 2) catalogErrors.push(`"${key}" has only one form to choose from`);
    for (const name of new Set(names(food))) {
      if (byName.has(name)) catalogErrors.push(`"${name}" names both "${byName.get(name)}" and "${key}"`);
      byName.set(name, key);
    }
  }
}

/** Forgets the catalog, so a changed one can be checked from the start. */
export function resetFoods(): void {
  byName.clear();
}

/** The key of the food an ingredient's `item` names, or undefined if the catalog does not have it. */
export function findFood(item: string): string | undefined {
  const name = plain(item);
  return byName.get(name) ?? byName.get(name.replace(/s$/, '')) ?? byName.get(name.replace(/es$/, '')) ?? byName.get(name.replace(/ies$/, 'y'));
}

let patterns: Array<{ key: string; name: string; find: RegExp }> | undefined;
const namePatterns = () => patterns ??= [...byName].map(([name, key]) => ({ key, name, find: new RegExp(`(?<![a-z-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:e?s)?(?![a-z])`) })).sort((a, b) => b.name.length - a.name.length);

/** Foods named in a scraped ingredient line, longest names first, so "cream cheese" is not cream. */
export function foodsIn(line: string): string[] {
  let rest = plain(line);
  const found: Array<{ key: string; at: number }> = [];
  for (const { key, find } of namePatterns()) {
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
  for (let k: string | undefined = key; k && FOODS[k] && !keys.includes(k); k = FOODS[k]!.kind ?? FOODS[k]!.of) keys.push(k);
  return keys;
}
