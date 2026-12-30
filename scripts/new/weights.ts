/** Amounts in grams: from the recipe when it gives a weight, otherwise from the densities and weights in config/foods.json. */
import type { Bought } from './data.ts';
import { findFood, FOODS, lineage } from './foods.ts';
import { parseAmount } from './scale.ts';

/** Milliliters in each US volume unit. */
export const ML: Record<string, number> = { teaspoon: 4.929, tablespoon: 14.787, 'fluid ounce': 29.574, cup: 236.588, pint: 473.176, quart: 946.353, ml: 1, milliliter: 1, liter: 1000 };
const GRAMS: Record<string, number> = { g: 1, gram: 1, kg: 1000, ounce: 28.35, pound: 453.592 };

const N = '\\d+ \\d\\/\\d|\\d+\\/\\d+|\\d*\\.\\d+|\\d+';
const one = (word: string) => word.replace(/^(pinch|bunch|inch)es$/, '$1').replace(/^leaves$/, 'leaf').replace(/s$/, '');

export interface Grams { low: number; high: number; from: 'recipe' | 'table' }

export function grams(b: Bought): Grams | undefined {
  // What the recipe says it weighs is better than any table.
  for (const amount of [b.qty ?? [], b.also ?? []].flat()) {
    const g = read(amount, GRAMS);
    if (g) return { ...g, from: 'recipe' };
  }
  const key = findFood(b.item);
  if (!key || !b.qty) return undefined;
  const kinds = lineage(key).map(k => FOODS[k]!);

  const volume = read(b.qty, ML);
  if (volume) {
    const density = kinds.find(k => k.density !== undefined)?.density;
    const forms = typeof density === 'object' ? density : undefined;
    const form = forms && Object.keys(forms).find(f => new RegExp(`\\b${f}\\b`, 'i').test(`${b.note ?? ''} ${b.item}`));
    const perMl = forms ? forms[form ?? Object.keys(forms)[0]!] : (density as number | undefined);
    return perMl ? { low: volume.low * perMl, high: volume.high * perMl, from: 'table' } : undefined;
  }

  // "2 large", "3 cloves", "1 small clove", "4".
  const m = b.qty.match(new RegExp(`^(?:about )?(${N})(?: (?:to|or) (${N}))?((?: [a-z-]+)*)$`, 'i'));
  const weights = kinds.find(k => k.weights)?.weights;
  if (!m || !weights) return undefined;
  const named = m[3]!.trim().split(' ').filter(Boolean).map(one).filter(w => w !== 'whole');
  const each = named.length ? named.map(w => weights[w]).find(w => w !== undefined) : Object.values(weights)[0];
  if (!each) return undefined;
  const low = parseAmount(m[1]!);
  return { low: low * each, high: (m[2] ? parseAmount(m[2]) : low) * each, from: 'table' };
}

/** Adds up "1 1/2 to 2 pounds" or "3 pounds 12 ounces" in the given units. */
function read(amount: string, units: Record<string, number>): { low: number; high: number } | undefined {
  const parts = [...amount.matchAll(new RegExp(`(${N})(?: (?:to|or) (${N}))? ?(fluid ounces?|[a-z]+)`, 'gi'))];
  let low = 0;
  let high = 0;
  for (const [, from, to, unit] of parts) {
    const size = units[one(unit!.toLowerCase())];
    if (!size) return undefined;
    low += parseAmount(from!) * size;
    high += parseAmount(to ?? from!) * size;
  }
  return parts.length ? { low, high } : undefined;
}
