/** Amounts in grams: from the recipe when it gives a weight, otherwise from the densities and weights in config/foods.json. */
import { findUnit, readAll, readAmount, type Amount, type Part } from './amount.ts';
import type { Bought } from './model.ts';
import { findFood, FOODS } from './foods.ts';

export interface Grams { low: number; high: number; from: 'recipe' | 'table' }

const sum = (all: Array<{ low: number; high: number } | undefined>) =>
  all.length && all.every(x => x !== undefined) ? all.reduce((a, b) => ({ low: a.low + b.low, high: a.high + b.high })) : undefined;
const times = (p: Part, by: number | undefined) => (by ? { low: p.low * by, high: p.high * by } : undefined);

/** The size of one, read as an amount: "15-ounce", "roughly 7-ounce", "3- to 6-inch". */
const sizeOf = (p: Part) => (p.size ? readAmount(p.size.replace(/^roughly /, 'about ').replace(/-(?=[a-z])/g, ' ').replace(/-(?= to)/, ''))?.parts[0] : undefined);
const timesSize = (p: Part, size: Part, by: number) => ({ low: p.low * size.low * by, high: p.high * size.high * by });

/** The weight an amount states itself: "6 ounces", or the ounces in "2 (15-ounce) cans". */
function stated(p: Part) {
  if (p.unit?.g) return times(p, p.unit.g);
  const size = sizeOf(p);
  return size?.unit?.g ? timesSize(p, size, size.unit.g) : undefined;
}

/** The ways a cup of this food can be cut or packed, when they weigh differently and the recipe names none of them. */
export function unclearForms(b: Bought): string[] {
  const density = FOODS[findFood(b.item) ?? '']?.density;
  if (typeof density !== 'object' || !b.qty || !readAll(b.qty)?.some(a => a.parts.some(p => p.unit?.ml))) return [];
  // A weight in the recipe itself settles it.
  if (grams(b)?.from === 'recipe') return [];
  const forms = Object.keys(density);
  return forms.length > 1 && !forms.some(f => named(f, b)) && !OTHER.test(b.note ?? '') ? forms : [];
}
/** Ways to cut a food that it may have no weight for. Then it gets none, rather than the weight of another way. */
const OTHER = /\b(?:grated|puréed|crushed|sprigs|shaved|riced)\b/i;
const ALSO: Record<string, string> = { chopped: 'chopped|minced|diced', leaves: 'leaves|torn', shredded: 'shredded|grated' };
/** Looks at the amount too, for "1 packed cup". */
const named = (form: string, b: Bought) => new RegExp(`\\b(?:${ALSO[form] ?? form})\\b`, 'i').test(`${b.qty ?? ''} ${b.note ?? ''} ${b.item}`);

/** The usual kitchen reckoning, in milliliters: a pinch is 1/16 teaspoon, a dash 1/8, and 20 drops a milliliter. */
const TINY: Record<string, number> = { pinch: 0.31, dash: 0.62, drop: 0.05 };

export function grams(b: Bought): Grams | undefined {
  // What the recipe says it weighs is better than any table.
  for (const text of [b.qty ?? [], b.also ?? []].flat()) {
    const g = sum((readAll(text) ?? []).flatMap(a => a.parts).map(stated));
    if (g) return { ...g, from: 'recipe' };
  }
  const key = findFood(b.item);
  const amounts = b.qty && readAll(b.qty);
  if (!key || !amounts) return undefined;
  // Only the food's own numbers: lemon juice is a kind of lemon, but does not weigh like one.
  const { density, weights } = FOODS[key]!;
  const forms = typeof density === 'object' ? density : undefined;
  const form = forms && (Object.keys(forms).find(f => new RegExp(`\\b${f}\\b`, 'i').test(b.note ?? '')) ?? Object.keys(forms).find(f => named(f, b)));
  if (forms && !form && OTHER.test(b.note ?? '')) return undefined;
  const perMl = forms ? forms[form ?? Object.keys(forms)[0]!] : (density as number | undefined);

  const weigh = (p: Part) => {
    const tiny = p.unit && TINY[p.unit.one];
    if (tiny && !weights?.[p.unit!.one]) return times(p, perMl && perMl * tiny);
    if (p.unit?.ml) return times(p, perMl && perMl * p.unit.ml);
    if (stated(p)) return stated(p);
    // "1 (2-inch) piece" of a food with a weight per inch, such as ginger.
    const size = sizeOf(p);
    if (size?.unit?.one === 'inch' && weights?.inch) return timesSize(p, size, weights.inch);
    // "2 large", "3 cloves", "1 small clove", "4".
    const sizes = [p.unit?.one, ...p.words].filter(w => w && w !== 'whole') as string[];
    return times(p, weights && (sizes.length ? [[...p.words, p.unit?.one].filter(Boolean).join(' '), ...sizes].map(w => weights[w]).find(w => w !== undefined) : Object.values(weights)[0]));
  };
  const g = sum(amounts.flatMap((a: Amount) => a.parts).map(weigh));
  return g && { ...g, from: 'table' };
}

export const CUP = findUnit('cup')!.ml!;
