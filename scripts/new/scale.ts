/** Scales the amounts in an ingredient line and leaves sizes ("15-ounce can", "2-inch pieces") alone. */

const GLYPHS: Record<string, number> = {
  '½': 1 / 2, '¼': 1 / 4, '¾': 3 / 4, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8, '⅙': 1 / 6, '⅕': 1 / 5,
};
const G = Object.keys(GLYPHS).join('');
const NUMBER = new RegExp(`\\d+\\s*[${G}]|[${G}]|\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d*\\.\\d+|\\d+`, 'g');
const WORDS: Record<string, string> = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', a: '1', an: '1' };

const METRIC = '(?:grams?|g|kg|kilograms?|ml|millilit(?:er|re)s?|cl|l|lit(?:er|re)s?)';
const MEASURE = `(?:${METRIC}|cups?|teaspoons?|tsp|tablespoons?|tbsp|tbs|ounces?|oz|pounds?|lbs?|quarts?|pints?|sticks?|cloves?|sprigs?|bunch(?:es)?|heads?|ears?|eggs?|tea bags?|pinch(?:es)?|handfuls?)`;
const IS_METRIC = new RegExp(`^\\s*${METRIC}\\b`, 'i');
const IS_MEASURE = new RegExp(`^\\s*(?:[a-z]+\\s+)?${MEASURE}\\b`, 'i');
/** "One 14-ounce can" and "a pinch" count; "a third" and "a few drops" do not. */
const COUNT_WORD = new RegExp(`^(?:(?:one|two|three|four|five|six)(?=\\s(?!thirds?|quarters?|hal))|an?(?=\\s${MEASURE}\\b))`, 'i');
const PLURALS: Record<string, string> = {
  cup: 'cups', teaspoon: 'teaspoons', tablespoon: 'tablespoons', ounce: 'ounces', pound: 'pounds', quart: 'quarts',
  pint: 'pints', stick: 'sticks', clove: 'cloves', sprig: 'sprigs', can: 'cans', bunch: 'bunches', head: 'heads',
  package: 'packages', jar: 'jars', slice: 'slices', pinch: 'pinches', handful: 'handfuls', stalk: 'stalks', gram: 'grams', egg: 'eggs', piece: 'pieces', wedge: 'wedges', sheet: 'sheets',
};
const SINGULARS = Object.fromEntries(Object.entries(PLURALS).map(([one, many]) => [many, one]));

export function parseAmount(s: string): number {
  const glyph = s.match(new RegExp(`^(\\d*)\\s*([${G}])$`));
  if (glyph) return Number(glyph[1] || 0) + GLYPHS[glyph[2]!]!;
  const mixed = s.match(/^(?:(\d+)\s+)?(\d+)\/(\d+)$/);
  if (mixed) return Number(mixed[1] ?? 0) + Number(mixed[2]) / Number(mixed[3]);
  return Number(s);
}

const FRACTIONS: Array<[number, string]> = [
  [0, ''], [1 / 16, '1/16'], [1 / 8, '⅛'], [1 / 6, '⅙'], [1 / 4, '¼'], [1 / 3, '⅓'], [3 / 8, '⅜'], [1 / 2, '½'], [5 / 8, '⅝'],
  [2 / 3, '⅔'], [3 / 4, '¾'], [5 / 6, '5/6'], [7 / 8, '⅞'], [1, ''],
];

export function formatAmount(n: number, decimal: boolean): string {
  if (decimal) return String(n >= 10 ? Math.round(n) : Math.round(n * 10) / 10 || Math.round(n * 100) / 100);
  const whole = Math.floor(n);
  const [value, glyph] = FRACTIONS.reduce((a, b) => (Math.abs(b[0] - (n - whole)) < Math.abs(a[0] - (n - whole)) ? b : a));
  if (Math.abs(value - (n - whole)) > 0.03) return String(Math.round(n * 100) / 100);
  const units = whole + (value === 1 ? 1 : 0);
  if (!glyph) return String(units);
  return units ? `${units}${glyph.includes('/') ? ' ' : ''}${glyph}` : glyph;
}

/** Adds two amounts in the same unit ("1 teaspoon" and "1/4 teaspoon"), or joins them with a plus sign. */
export function addAmounts(a?: string, b?: string): string | undefined {
  if (!a || !b) return a ?? b;
  const read = (s: string) => {
    const m = s.match(new RegExp(`^(${NUMBER.source})(?:\\s*(?:to|-|–)\\s*(${NUMBER.source}))?\\s*(\\D*)$`));
    if (!m) return undefined;
    const low = parseAmount(m[1]!);
    return { low, high: m[2] ? parseAmount(m[2]) : low, unit: m[3]!.toLowerCase().replace(/^\w+/, w => SINGULARS[w] ?? w) };
  };
  const x = read(a);
  const y = read(b);
  if (!x || !y || x.unit !== y.unit) return `${a} + ${b}`;
  const metric = IS_METRIC.test(x.unit);
  const low = x.low + y.low;
  const high = x.high + y.high;
  const number = low === high ? formatAmount(low, metric) : `${formatAmount(low, metric)} to ${formatAmount(high, metric)}`;
  return [number, high > 1 ? x.unit.replace(/^\w+/, w => PLURALS[w] ?? w) : x.unit].filter(Boolean).join(' ');
}

export interface Piece { text: string; changed: boolean }

export function scaleLine(source: string, factor: number): Piece[] {
  if (factor === 1) return [{ text: source, changed: false }];
  const line = source.replace(COUNT_WORD, w => WORDS[w.toLowerCase()]!);
  const pieces: Piece[] = [];
  const push = (text: string, changed: boolean) => { if (text) pieces.push({ text, changed }); };

  let cursor = 0;
  let previous: { end: number; scaled: boolean } | undefined;
  let anyScaled = false;
  let sizeParenthesis = -1;
  for (const match of line.matchAll(NUMBER)) {
    const start = match.index!;
    const end = start + match[0].length;
    const before = line.slice(0, start);
    const after = line.slice(end);
    const between = previous ? line.slice(previous.end, start) : '';
    const isSize = /^\s*[-–](?:\s*to\b|\s*[a-z])/i.test(after);
    const isRange = !!previous && /^\s*(?:-|–|to|or)\s*$/.test(between);
    const isLeading = /^[^\da-z]*(?:about |scant |heaping |generous |plus )?$/i.test(before);
    // "1 (13-ounce) can" and "1 (3 pound) chicken": the parenthesis is the size of one, not the amount.
    if (isRange === false && previous?.scaled && /^\s*\($/.test(between)) sizeParenthesis = line.indexOf(')', start);
    const inSize = start < sizeParenthesis;
    const isEach = /^[^,;)]*\beach\b/i.test(after) && !isLeading;

    let scale: boolean;
    if (isSize || inSize || isEach) scale = false;
    else if (isRange) scale = previous!.scaled;
    else if (isLeading) scale = true;
    else if (/(?:\bplus|\+)\s*$/i.test(before)) scale = true;
    else if (!anyScaled && /\bof\s+$/i.test(before)) scale = true;
    else scale = IS_MEASURE.test(after) && !/\binto\s+$/i.test(before);

    previous = { end, scaled: scale };
    if (!scale) continue;
    anyScaled = true;
    const value = parseAmount(match[0]) * factor;
    push(line.slice(cursor, start), false);
    push(formatAmount(value, IS_METRIC.test(after) || /\./.test(match[0])), true);
    cursor = end;
    const unit = after.match(/^(\s+(?:(?:small|medium|large|whole|heaping|scant|packed)\s+)?)([a-z]+)\b/i);
    const swapped = unit && (value > 1 ? PLURALS : SINGULARS)[unit[2]!.toLowerCase()];
    if (unit && swapped) {
      push(unit[1]! + swapped, false);
      cursor = end + unit[0].length;
    }
  }
  if (!anyScaled) return [{ text: source, changed: false }];
  push(line.slice(cursor), false);
  return pieces;
}

export const scaleText = (line: string, factor: number) => scaleLine(line, factor).map(p => p.text).join('');

/** "Serves 4 to 6" scales; "One 9-inch loaf" does not say how many it serves, so it is left alone. */
export function scaleYield(text: string, factor: number): string {
  if (factor === 1) return text;
  return /^(?:Serves|Makes|About|\d)/i.test(text) ? text.replace(/^(\D*)(.*)$/, (_, lead, rest) => lead + scaleText(rest, factor)) : text;
}

/** After scaling, writes amounts the way they are measured: 8 tablespoons is 1/2 cup, and there is no 1/6 cup measure. */
export function measurable(amount: string): string {
  const m = amount.match(new RegExp(`^(${NUMBER.source}) (teaspoon|tablespoon|cup)s?$`));
  if (!m) return amount;
  const each = { teaspoon: 1, tablespoon: 3, cup: 48 }[m[2] as 'cup'];
  let left = parseAmount(m[1]!) * each;
  const plain = (n: number, unit: string) => `${formatAmount(n, false)} ${n > 1 ? PLURALS[unit] : unit}`;
  const near = (n: number, of: number) => Math.abs(n / of - Math.round(n / of)) < 0.02;
  // A whole number of quarter, third or half cups; then whole or half tablespoons; then teaspoons.
  if (left >= 12 && (near(left, 12) || near(left, 16))) return plain(left / 48, 'cup');
  if (left >= 3 && near(left, 1.5)) return plain(left / 3, 'tablespoon');
  const parts: string[] = [];
  const cups = Math.floor(left / 12 + 0.01) * 12;
  if (cups) { parts.push(plain(cups / 48, 'cup')); left -= cups; }
  const spoons = Math.floor(left / 3 + 0.01);
  if (spoons) { parts.push(plain(spoons, 'tablespoon')); left -= spoons * 3; }
  if (left > 0.05) parts.push(near(left, 0.25) || near(left, 1 / 8) && left < 0.5 ? plain(left, 'teaspoon') : near(left - 0.5, 1 / 8) && left > 0.5 && left < 1 ? `½ teaspoon + ${plain(left - 0.5, 'teaspoon')}` : plain(left, 'teaspoon'));
  return parts.join(' + ');
}
