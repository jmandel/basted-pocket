/**
 * The one reader for amounts in recipe files: "1 1/2 cups", "2 to 3 tablespoons", "1 (15-ounce) can",
 * "about 6 pounds", "3 pounds 12 ounces". Scaling, adding, converting and checking all work on what it returns.
 */

interface Unit { one: string; many: string; ml?: number; g?: number; decimal?: boolean; aka?: string[] }
const u = (one: string, many: string, more: Partial<Unit> = {}): Unit => ({ one, many, ...more });
export const UNITS: Unit[] = [
  u('teaspoon', 'teaspoons', { ml: 4.929, aka: ['tsp'] }), u('tablespoon', 'tablespoons', { ml: 14.787, aka: ['tbsp', 'tbs'] }),
  u('fluid ounce', 'fluid ounces', { ml: 29.574 }), u('cup', 'cups', { ml: 236.588 }), u('pint', 'pints', { ml: 473.176 }),
  u('quart', 'quarts', { ml: 946.353 }), u('gallon', 'gallons', { ml: 3785.41 }),
  u('ml', 'ml', { ml: 1, decimal: true, aka: ['milliliter', 'millilitre'] }), u('liter', 'liters', { ml: 1000, decimal: true, aka: ['litre', 'l'] }),
  u('ounce', 'ounces', { g: 28.35, aka: ['oz'] }), u('pound', 'pounds', { g: 453.592, aka: ['lb'] }),
  u('g', 'g', { g: 1, decimal: true, aka: ['gram'] }), u('kg', 'kg', { g: 1000, decimal: true, aka: ['kilogram'] }),
  ...[
    'pinch/pinches', 'dash/dashes', 'splash/splashes', 'drop', 'handful', 'clove', 'bulb', 'head', 'stalk', 'stem', 'sprig', 'bunch/bunches', 'leaf/leaves', 'ear',
    'slice', 'wedge', 'strip', 'piece', 'fillet', 'block', 'stick', 'sheet', 'round', 'loaf/loaves', 'link', 'rib', 'cube', 'scoop',
    'batch/batches', 'ball', 'bundle', 'cob', 'can', 'jar', 'bottle', 'tube', 'box/boxes', 'bag', 'package', 'packet', 'envelope', 'container', 'basket', 'glass/glasses', 'sleeve', 'knob', 'carton', 'tub', 'tea bag', 'dozen/dozen',
    'inch/inches',
  ].map(w => { const [one, many] = w.split('/'); return u(one!, many ?? `${one}s`); }),
  u('cm', 'cm', { decimal: true }), u('mm', 'mm', { decimal: true }),
];
const unitByName = new Map(UNITS.flatMap(x => [x.one, x.many, ...(x.aka ?? []), ...(x.aka ?? []).map(a => `${a}s`)].map(n => [n, x] as const)));
export const findUnit = (name: string) => unitByName.get(name.toLowerCase());

const GLYPHS: Record<string, number> = { '½': 1 / 2, '¼': 1 / 4, '¾': 3 / 4, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8, '⅙': 1 / 6, '⅕': 1 / 5 };
const G = Object.keys(GLYPHS).join('');
export const NUMBER = `\\d+ ?[${G}]|[${G}]|\\d+ \\d+/\\d+|\\d+/\\d+|\\d*\\.\\d+|\\d+`;

export function readNumber(s: string): number {
  const glyph = s.match(new RegExp(`^(\\d*) ?([${G}])$`));
  if (glyph) return Number(glyph[1] || 0) + GLYPHS[glyph[2]!]!;
  const mixed = s.match(/^(?:(\d+) )?(\d+)\/(\d+)$/);
  return mixed ? Number(mixed[1] ?? 0) + Number(mixed[2]) / Number(mixed[3]) : Number(s);
}

const FRACTIONS: Array<[number, string]> = [
  [0, ''], [1 / 16, '1/16'], [1 / 8, '⅛'], [1 / 6, '⅙'], [1 / 4, '¼'], [1 / 3, '⅓'], [3 / 8, '⅜'], [1 / 2, '½'], [5 / 8, '⅝'],
  [2 / 3, '⅔'], [3 / 4, '¾'], [5 / 6, '5/6'], [7 / 8, '⅞'], [1, ''],
];
export function writeNumber(n: number, decimal = false): string {
  if (decimal) return String(n >= 10 ? Math.round(n) : Math.round(n * 10) / 10 || Math.round(n * 100) / 100);
  const whole = Math.floor(n);
  const [value, glyph] = FRACTIONS.reduce((a, b) => (Math.abs(b[0] - (n - whole)) < Math.abs(a[0] - (n - whole)) ? b : a));
  if (Math.abs(value - (n - whole)) > 0.03) return String(Math.round(n * 100) / 100);
  const units = whole + (value === 1 ? 1 : 0);
  if (!glyph) return String(units);
  return units ? `${units}${glyph.includes('/') ? ' ' : ''}${glyph}` : glyph;
}

export interface Part {
  low: number;
  high: number;
  /** "to" or "or", as the source has it. */
  between?: string;
  /** The size of one: "15-ounce". Never scales. */
  size?: string;
  /** "large", "small", "heaping". */
  words: string[];
  unit?: Unit;
}
export interface Amount { about: boolean; before?: string; parts: Part[] }

const WORDS = 'small|medium|large|extra-large|whole|scant|heaping|heaped|rounded|generous|thick|thin|packed|loosely packed|loose|big|little';
const UNIT_PATTERN = [...unitByName.keys()].sort((a, b) => b.length - a.length).join('|');
const PART = new RegExp(`^(${NUMBER})(?: ?(to|or|-|–) ?(${NUMBER}))?((?: (?:${WORDS}))*)(?: \\(([^()]+)\\))?((?: (?:${WORDS}))*)(?: ?(${UNIT_PATTERN})(?![a-z]))?`, 'i');

/** Undefined when the text is not an amount the site can work with, such as "to taste" or "half". */
export function readAmount(text: string): Amount | undefined {
  let rest = text.trim();
  const lead = rest.match(/^(?:(about) )?(?:(up to|almost|scant|heaping|heaped|rounded|generous|a few) ?)?/i)!;
  const few = lead[2]?.toLowerCase() === 'a few';
  rest = rest.slice(lead[0].length);
  if (few) {
    const unit = findUnit(rest);
    return unit ? { about: !!lead[1], before: `a few ${unit.many}`, parts: [] } : undefined;
  }
  const parts: Part[] = [];
  while (rest) {
    const m = rest.match(PART);
    if (!m) return undefined;
    const low = readNumber(m[1]!);
    parts.push({
      low, high: m[3] ? readNumber(m[3]) : low, between: m[3] ? (m[2] === 'or' ? 'or' : 'to') : undefined,
      size: m[5], words: `${m[4]}${m[6]}`.trim().split(' ').filter(Boolean), unit: m[7] ? findUnit(m[7]) : undefined,
    });
    rest = rest.slice(m[0].length);
    if (!rest) break;
    // Only a second measure may follow: "1 cup plus 2 tablespoons", "3 pounds 12 ounces".
    const next = rest.match(/^ (?:(?:plus|\+) )?(?=[\d.½¼¾⅓⅔⅛⅜⅝⅞])/);
    if (!next || !parts.at(-1)!.unit) return undefined;
    rest = rest.slice(next[0].length);
  }
  return parts.length ? { about: !!lead[1], before: lead[2]?.toLowerCase(), parts } : undefined;
}

function writePart(p: Part): string {
  const decimal = p.unit?.decimal;
  const numbers = p.between ? `${writeNumber(p.low, decimal)} ${p.between} ${writeNumber(p.high, decimal)}` : writeNumber(p.low, decimal);
  return [numbers, ...p.words, p.size && `(${p.size})`, p.unit && (p.high > 1 ? p.unit.many : p.unit.one)].filter(Boolean).join(' ');
}

const SPOON = findUnit('teaspoon')!;
const TABLE = findUnit('tablespoon')!;
const CUP = findUnit('cup')!;
const near = (n: number, of: number) => Math.abs(n / of - Math.round(n / of)) < 0.02;

/** The same volume in spoons and cups that exist: 8 tablespoons is 1/2 cup, and there is no 1/6 cup. */
function measurable(p: Part): Part[] {
  const spoons = p.unit === SPOON ? 1 : p.unit === TABLE ? 3 : p.unit === CUP ? 48 : 0;
  if (!spoons || p.between || p.words.length || p.size) return [p];
  const part = (n: number, unit: Unit): Part => ({ low: n, high: n, words: [], unit });
  let left = p.low * spoons;
  if (left >= 12 && (near(left, 12) || near(left, 16))) return [part(left / 48, CUP)];
  if (left >= 3 && left <= 21 && near(left, 3)) return [part(left / 3, TABLE)];
  const parts: Part[] = [];
  if (left >= 12) {
    const cups = Math.max(...[12, 16].map(m => Math.floor(left / m + 0.01) * m));
    parts.push(part(cups / 48, CUP));
    left -= cups;
  }
  if (left >= 3 && near(left, 1.5)) return [...parts, part(left / 3, TABLE)];
  if (left >= 2.99) {
    const table = Math.floor(left / 3 + 0.01);
    parts.push(part(table, TABLE));
    left -= table * 3;
  }
  if (left < 0.05) return parts;
  // Three eighths, five eighths and seven eighths of a teaspoon take two spoons.
  const half = [0.75, 0.5, 0.25].find(h => left > h && near(left - h, 0.125) && !near(left, 0.25) && left < 1);
  return [...parts, ...(half ? [part(half, SPOON), part(left - half, SPOON)] : [part(left, SPOON)])];
}

export function writeAmount(a: Amount, factor = 1): string {
  if (!a.parts.length) return `${a.about ? 'about ' : ''}${a.before}`;
  let parts = a.parts.map(p => ({ ...p, low: p.low * factor, high: p.high * factor }));
  const [first, second] = parts;
  if (factor !== 1) {
    if (parts.length === 2 && first!.unit?.one === 'pound' && second!.unit?.one === 'ounce') {
      const ounces = first!.low * 16 + second!.low;
      parts = [{ ...first!, low: Math.floor(ounces / 16), high: Math.floor(ounces / 16) }, { ...second!, low: ounces % 16, high: ounces % 16 }].filter(p => p.low > 0.01);
    } else if (parts.length > 1 && parts.every(p => [SPOON, TABLE, CUP].includes(p.unit!) && !p.between)) {
      parts = measurable({ low: parts.reduce((n, p) => n + (p.low * p.unit!.ml!) / SPOON.ml!, 0), high: 0, words: [], unit: SPOON });
    } else parts = parts.flatMap(measurable);
  }
  const joiner = parts.some(p => p.unit?.g) ? ' ' : ' plus ';
  return `${a.about ? 'about ' : ''}${a.before ? `${a.before} ` : ''}${parts.map(writePart).join(joiner)}`;
}

/** Adds amounts in the same unit, or puts them side by side. */
export function addAmounts(a?: string, b?: string): string | undefined {
  if (!a || !b) return a ?? b;
  const x = readAmount(a);
  const y = readAmount(b);
  const [p, q] = [x?.parts[0], y?.parts[0]];
  const alike = x && y && p && q && x.parts.length === 1 && y.parts.length === 1 && x.before === y.before && p.unit === q.unit && p.size === q.size && p.words.join() === q.words.join();
  if (!alike) return `${a} + ${b}`;
  const ranged = p.between ?? q.between;
  return writeAmount({ ...x, about: x.about || y.about, parts: [{ ...p, low: p.low + q.low, high: p.high + q.high, between: ranged && 'to' }] });
}

/** Amounts joined with a plus sign by addAmounts, read one by one. */
export const readAll = (text: string): Amount[] | undefined => {
  const all = text.split(' + ').map(readAmount);
  return all.every(a => a !== undefined) ? all : undefined;
};
export const scaleAmount = (text: string, factor: number) => readAll(text)?.map(a => writeAmount(a, factor)).join(' + ') ?? text;

/** Grams as they read in a recipe: whole from 10 up, one decimal below. */
export function writeGrams(low: number, high: number): string {
  const [a, b] = [writeNumber(low, true), writeNumber(high, true)];
  return `${a === b ? a : `${a} to ${b}`} g`;
}
