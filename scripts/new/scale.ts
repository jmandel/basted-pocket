import { readNumber, writeNumber } from './amount.ts';

/** Scales the amounts in a scraped ingredient line and leaves sizes ("15-ounce can", "2-inch pieces") alone. */

const G = '½¼¾⅓⅔⅛⅜⅝⅞⅙⅕';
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
    const value = readNumber(match[0].replace(/\s+/g, ' ')) * factor;
    push(line.slice(cursor, start), false);
    push(writeNumber(value, IS_METRIC.test(after) || /\./.test(match[0])), true);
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
  // "Makes 16 (6 to 8 servings)" counts the same food twice, so both numbers change.
  const counted = text.match(/^(.*) \((\d.* servings?)\)$/i);
  if (counted) return `${scaleYield(counted[1]!, factor)} (${scaleText(counted[2]!, factor)})`;
  return /^(?:Serves|Makes|About|\d)/i.test(text) ? text.replace(/^(\D*)(.*)$/, (_, lead, rest) => lead + scaleText(rest, factor)) : text;
}
