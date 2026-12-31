/** How an ingredient row reads, shared by the pages, the Markdown and the search data. */
import { readAmount, scaleAmount } from './amount.ts';
import { eachBought, isChoice, type Bought, type Choice } from './model.ts';
import { FOODS, findFood, lineage } from './foods.ts';
import { grams } from './weights.ts';

/** An amount on the page: its text, whether it stays the same at any scale, and what it weighs. */
export interface Quantity { text: string; fixed?: boolean; grams?: [number, number] }
export interface Piece { text?: string; amount?: Quantity; also?: Quantity }

export interface View {
  /** What the recipe needs, for scanning. */
  food: string;
  /** For things that are counted, to go with the number. */
  names?: { one: string; many: string };
  amount?: Quantity;
  /** The same amount in other units. */
  also?: Quantity;
  note?: string;
  /** The id of another saved recipe that makes it. */
  recipe?: string;
  /** For a choice whose options differ in amount: the options in full. */
  detail?: Piece[];
}

/** An amount as it reads on the page, with real fractions. */
export const tidy = (s: string) => scaleAmount(s, 1);

const join = (parts: Array<string | false | undefined>) => parts.filter(Boolean).join(', ') || undefined;
const same = (b: Bought) => JSON.stringify([b.qty, b.also, b.fixed]);
/** "2 small" beside "1 large" is another choice, not the same amount in other units. */
const isCount = (s?: string) => !!s && !!readAmount(s)?.parts.every(p => !p.unit);
export const others = (also?: string | string[], fixed?: boolean, qty?: string): Quantity | undefined => {
  const text = [also ?? []].flat().map(a => (isCount(qty) && isCount(a) ? 'or ' : '') + tidy(a)).join(', ');
  return text ? { text, fixed } : undefined;
};
function quantity(options: Bought[]): Quantity | undefined {
  const [first] = options;
  if (!first?.qty) return undefined;
  const weights = options.map(grams);
  // Options such as two kinds of flour can weigh a little differently, which shows as a range.
  const known = weights.every(w => w !== undefined) ? ([Math.min(...weights.map(w => w.low)), Math.max(...weights.map(w => w.high))] as [number, number]) : undefined;
  return { text: tidy(first.qty), fixed: first.fixed, grams: known };
}

/** "the recipe does not say whether fresh dill or dried dill" */
const unclear = (b: Bought) => `the recipe does not say whether ${(FOODS[findFood(b.item) ?? '']?.choose ?? []).map(k => FOODS[k]!.name).join(' or ')}`;

function counted(b: Bought): View['names'] {
  const food = FOODS[findFood(b.item) ?? ''];
  const parts = b.qty ? readAmount(b.qty)?.parts : undefined;
  return food?.plural && parts?.length === 1 && !parts[0]!.unit ? { one: food.name, many: food.plural } : undefined;
}

export function view(i: Bought | Choice): View {
  if (!isChoice(i)) return { food: i.item, names: counted(i), amount: quantity([i]), also: others(i.also, i.fixed, i.qty), note: join([i.note, i.optional && 'optional', i.unclear && unclear(i)]), recipe: i.recipe };
  const options = i.or.map(o => [o].flat());
  const [first] = eachBought(i);
  const note = join([i.mix && (i.mix === 'all' ? 'mixed' : 'one or a mix'), i.note, i.optional && 'optional']);
  if (options.every(o => o.length === 1 && same(o[0]!) === same(first!))) {
    const shares = options.every(o => o[0]!.note === first!.note);
    return {
      // A note that belongs to one option stays with it: "nondairy milk (unsweetened) or water".
      food: options.map(o => o[0]!.item + (shares ? '' : o[0]!.note ? ` (${o[0]!.note})` : '')).reduce((all, x, n, { length }) => all + (n < length - 1 ? ', ' : i.mix === 'all' ? ' and ' : ' or ') + x),
      amount: quantity(options.flat()),
      also: others(first!.also, first!.fixed) ?? others(i.also),
      note: join([shares && first!.note, note]),
    };
  }
  // Options with different amounts go under the food they have in common, or under both names.
  const families = eachBought(i).map(b => lineage(findFood(b.item) ?? ''));
  const shared = families[0]!.find(k => families.every(f => f.includes(k)));
  const detail: Piece[] = options.flatMap((option, n) => [
    ...(n ? [{ text: ', or ' }] : []),
    ...option.flatMap((b, k): Piece[] => [
      ...(k ? [{ text: ' and ' }] : []),
      ...(b.qty ? [{ amount: quantity([b]), also: others(b.also, b.fixed) }] : []),
      { text: b.item + (b.note ? ` (${plainSentence(b.note)})` : '') },
    ]),
  ]);
  return { food: shared ? FOODS[shared]!.plural ?? FOODS[shared]!.name : [...new Set(options.map(o => o.map(b => b.item).join(' and ')))].join(' or '), also: others(i.also), note, detail };
}

const piece = (p: Piece) => p.text ?? `${p.amount!.text}${p.also ? ` (${p.also.text})` : ''} `;

export function plain(i: Bought | Choice): string {
  const v = view(i);
  if (v.detail) return `${v.food}: ${v.detail.map(piece).join('')}${v.also ? `, ${v.also.text}` : ''}${v.note ? `, ${plainSentence(v.note)}` : ''}`;
  return [v.amount?.text, v.also && `(${v.also.text})`, v.food].filter(Boolean).join(' ') + (v.note ? `, ${plainSentence(v.note)}` : '');
}

const GLYPHS: Record<string, string> = { '1/2': '½', '1/4': '¼', '3/4': '¾', '1/3': '⅓', '2/3': '⅔', '1/8': '⅛', '3/8': '⅜', '5/8': '⅝', '7/8': '⅞' };
/** "16 1/2 by 12 1/4 inches" with real fractions. */
const fractions = (s: string) => s.replace(/(?:(\d+)[ -])?(?<![\d/])(\d\/\d)(?![\d/])/g, (m, whole, f) => (GLYPHS[f] ? `${whole ?? ''}${GLYPHS[f]}` : m));

/** A sentence split at its marked amounts: {16} and {1 1/2 cups} scale, {=100 ml} does not. */
export function sentence(text: string): Piece[] {
  return text.split(/(\{[^{}]*\})/).filter(Boolean).map(s => {
    const m = s.match(/^\{(=?)([^{}]*)\}$/);
    return m ? { amount: { text: tidy(m[2]!), fixed: !!m[1] } } : { text: fractions(s) };
  });
}
export const plainSentence = (text: string) => sentence(text).map(p => p.text ?? p.amount!.text).join('');

/** "2 large roasting pans", for a tool the recipe names in the singular. A pan named as an example ("such as a 12-inch pan") stays. */
export function severalOf(tool: string): string {
  return tool.replace(/\b(?:sheet|pan|skillet|tray|pot|stockpot|Dutch oven|dish|plate|bowl|platter|tin|mold|cake round|cake form|casserole|ramekin|bag|container|saucepan|planter)(?=$|,| (?:with|or|lined|that|about|big|and)\b| \()/g,
    (word, at: number) => (/\b(?:a|an|1) [^,]*$/.test(tool.slice(0, at)) ? word : `${word}${/sh$/.test(word) ? 'es' : 's'}`));
}
