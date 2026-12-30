/** Amounts in grams: from the recipe when it gives a weight, otherwise from the densities and weights in config/foods.json. */
import { findUnit, readAll, readAmount, type Amount, type Part } from './amount.ts';
import type { Bought } from './data.ts';
import { findFood, FOODS } from './foods.ts';

export interface Grams { low: number; high: number; from: 'recipe' | 'table' }

const sum = (all: Array<{ low: number; high: number } | undefined>) =>
  all.length && all.every(x => x !== undefined) ? all.reduce((a, b) => ({ low: a.low + b.low, high: a.high + b.high })) : undefined;
const times = (p: Part, by: number | undefined) => (by ? { low: p.low * by, high: p.high * by } : undefined);

/** The weight an amount states itself: "6 ounces", or the ounces in "2 (15-ounce) cans". */
function stated(p: Part) {
  if (p.unit?.g) return times(p, p.unit.g);
  const size = p.size && readAmount(p.size.replace(/-(?=[a-z])/g, ' ').replace(/-(?= to)/, ''))?.parts[0];
  return size && size.unit?.g ? { low: p.low * size.low * size.unit.g, high: p.high * size.high * size.unit.g } : undefined;
}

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
  const form = forms && Object.keys(forms).find(f => new RegExp(`\\b${f}\\b`, 'i').test(`${b.note ?? ''} ${b.item}`));
  const perMl = forms ? forms[form ?? Object.keys(forms)[0]!] : (density as number | undefined);

  const weigh = (p: Part) => {
    if (p.unit?.ml) return times(p, perMl && perMl * p.unit.ml);
    if (stated(p)) return stated(p);
    // "2 large", "3 cloves", "1 small clove", "4".
    const named = [p.unit?.one, ...p.words].filter(w => w && w !== 'whole') as string[];
    return times(p, weights && (named.length ? named.map(w => weights[w]).find(w => w !== undefined) : Object.values(weights)[0]));
  };
  const g = sum(amounts.flatMap((a: Amount) => a.parts).map(weigh));
  return g && { ...g, from: 'table' };
}

export const CUP = findUnit('cup')!.ml!;
