/** Finding recipes in the list. */
import type { Filters } from './store.ts';

export interface Card {
  id: string;
  href: string;
  title: string;
  source: string;
  tags: string[];
  minutes?: number;
  /** Widths of the full photo. */
  image?: number[];
  /** False when the page could not be saved, so the card only links to it. */
  saved: boolean;
  about?: string;
  /** Ingredient lines, each alone or with other names to search by. */
  lines: Array<string | [string, string]>;
  /** Foods it uses, by catalog key, with the broader foods above them. */
  foods: string[];
}

/** A food in the ingredients view. */
export interface FoodRow { key: string; name: string; aisle: string; staple?: boolean; aka?: string; /** The broader food it is listed under. */ under?: string }

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC');
const words = (s: string) => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const stem = (w: string) => (w.length > 3 ? w.replace(/(?:(?<=[oxs]|ch|sh)es|(?<!s)s)$/, '') : w);
const starts = (list: string[], term: string) => list.some(w => w.startsWith(term));

const indexed = new WeakMap<Card, { title: string[]; tags: string[]; source: string[]; lines: string[]; ingredients: string[][] }>();
function index(c: Card) {
  let i = indexed.get(c);
  if (!i) {
    indexed.set(c, i = {
      title: words(c.title), tags: c.tags.flatMap(words), source: words(c.source),
      lines: c.lines.map(l => (typeof l === 'string' ? l : l[0])), ingredients: c.lines.map(l => words(typeof l === 'string' ? l : l.join(' '))),
    });
  }
  return i;
}

/** Undefined means no match. `uses` are the ingredient lines that explain one. */
function match(c: Card, terms: string[]): { score: number; uses: string[] } | undefined {
  const i = index(c);
  // "sour cream" should first find sour cream, not sourdough in one line and cream in another.
  const whole = terms.length > 1 ? i.ingredients.findIndex(line => terms.every(t => starts(line, t))) : -1;
  if (whole >= 0 && !terms.every(t => starts(i.title, t))) return { score: 6 * terms.length, uses: [i.lines[whole]!] };
  let score = 0;
  const uses: string[] = [];
  for (const term of terms) {
    const line = i.ingredients.findIndex(l => starts(l, term));
    if (starts(i.title, term)) score += 8;
    else if (starts(i.tags, term)) score += 5;
    else if (line >= 0) { score += 3; if (!uses.includes(i.lines[line]!)) uses.push(i.lines[line]!); }
    else if (starts(i.source, term)) score += 1;
    else return undefined;
  }
  return { score, uses };
}

export interface Found { card: Card; uses: string[] }

export function find(cards: Card[], f: Filters): { found: Found[]; untimed: number } {
  const terms = words(f.q).map(stem);
  const matching = cards.flatMap((card, order) => {
    const hit = f.tags.every(t => card.tags.includes(t)) && f.foods.every(k => card.foods.includes(k)) ? match(card, terms) : undefined;
    return hit ? [{ card, order, ...hit }] : [];
  });
  const found = matching.filter(({ card }) => !f.time || (card.minutes === undefined ? f.untimed : card.minutes <= f.time));
  found.sort((a, b) =>
    f.sort === 'quick' ? (a.card.minutes ?? 1e9) - (b.card.minutes ?? 1e9)
      : f.sort === 'az' ? a.card.title.localeCompare(b.card.title)
        : b.score - a.score || a.order - b.order);
  return { found, untimed: f.time && !f.untimed ? matching.filter(m => m.card.minutes === undefined).length : 0 };
}

/** Foods whose name or other names have every word typed. */
export function findFoods(foods: FoodRow[], q: string): FoodRow[] {
  const terms = words(q).map(stem);
  return terms.length ? foods.filter(f => { const names = words(`${f.name} ${f.aka ?? ''}`); return terms.every(t => starts(names, t)); }) : foods;
}
