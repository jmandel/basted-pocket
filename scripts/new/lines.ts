/** How an ingredient row reads, shared by the pages, the Markdown and the search data. */
import { eachBought, isChoice, type Bought, type Choice } from './data.ts';
import { FOODS, findFood, lineage } from './foods.ts';

/** `q` marks text whose amounts scale. */
export interface Piece { text: string; q?: boolean }

export interface View {
  /** What the recipe needs, for scanning. */
  food: string;
  qty?: string;
  fixed?: boolean;
  /** The same amount in other units. */
  also?: string;
  note?: string;
  /** For a choice whose options differ in amount: the options in full. */
  detail?: Piece[];
}

const GLYPHS: Record<string, string> = { '1/2': '½', '1/4': '¼', '3/4': '¾', '1/3': '⅓', '2/3': '⅔', '1/8': '⅛', '3/8': '⅜', '5/8': '⅝', '7/8': '⅞' };
export const tidy = (s: string) => s.replace(/(?:(\d+) )?\b(\d\/\d)\b/g, (m, whole, f) => (GLYPHS[f] ? `${whole ?? ''}${GLYPHS[f]}` : m));

const join = (parts: Array<string | false | undefined>) => parts.filter(Boolean).join(', ') || undefined;
const amounts = (b: Bought) => JSON.stringify([b.qty, b.also, b.fixed]);
export const others = (also?: string | string[]) => [also ?? []].flat().map(tidy).join(', ') || undefined;

export function view(i: Bought | Choice): View {
  if (!isChoice(i)) return { food: i.item, qty: i.qty && tidy(i.qty), fixed: i.fixed, also: others(i.also), note: join([i.note && tidy(i.note), i.optional && 'optional']) };
  const options = i.or.map(o => [o].flat());
  const [first] = eachBought(i);
  const note = join([i.note && tidy(i.note), i.optional && 'optional']);
  if (options.every(o => o.length === 1 && amounts(o[0]!) === amounts(first!))) {
    return {
      food: options.map(o => o[0]!.item).join(' or '),
      qty: first!.qty && tidy(first!.qty),
      fixed: first!.fixed,
      also: others(first!.also) ?? others(i.also),
      note: join([...new Set(options.map(o => o[0]!.note && tidy(o[0]!.note))), note]),
    };
  }
  // Options with different amounts go under the food they have in common, or under both names.
  const families = eachBought(i).map(b => lineage(findFood(b.item) ?? ''));
  const shared = families[0]!.find(k => families.every(f => f.includes(k)));
  const detail: Piece[] = options.flatMap((option, n) => [
    ...(n ? [{ text: ', or ' }] : []),
    ...option.flatMap((b, k): Piece[] => [
      ...(k ? [{ text: ' and ' }] : []),
      ...(b.qty ? [{ text: tidy(b.qty), q: !b.fixed }, { text: ' ' }] : []),
      ...(b.also ? [{ text: '(' }, { text: others(b.also)!, q: !b.fixed }, { text: ') ' }] : []),
      { text: b.item + (b.note ? ` (${tidy(b.note)})` : '') },
    ]),
  ]);
  return { food: shared ? FOODS[shared]!.plural ?? FOODS[shared]!.name : [...new Set(options.map(o => o.map(b => b.item).join(' and ')))].join(' or '), also: others(i.also), note, detail };
}

export function plain(i: Bought | Choice): string {
  const v = view(i);
  if (v.detail) return `${v.food}: ${v.detail.map(p => p.text).join('')}${v.also ? `, ${v.also}` : ''}${v.note ? `, ${v.note}` : ''}`;
  return [v.qty, v.also && `(${v.also})`, v.food].filter(Boolean).join(' ') + (v.note ? `, ${v.note}` : '');
}
