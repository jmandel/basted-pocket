#!/usr/bin/env bun
/**
 * Tools for the checked-in recipes in recipes/. See recipes/README.md for the format.
 *   bun run recipes todo              links with missing or odd recipe data, and links with no recipe file
 *   bun run recipes source <id>       what the scraper saved for a link (--live reads the page again; --saved numbers the saved text when there is no recipe data)
 *   bun run recipes check [id...]     compare recipe files with their source
 *   bun run recipes findings <id>     each reader finding beside the comments it cites, in full, and the comments skipped (--by-comment: each comment above the findings that use it)
 *   bun run recipes foods [--all]     saved ingredient lines that name no food in config/foods.json; --all shows every match
 *   bun run recipes weights           which recipe amounts can be turned into grams, and how the food table compares
 *   bun run recipes add-foods <file>  put new foods, or more about known ones, into config/foods.json
 *   bun run recipes compared <id...>  record that a second agent has compared these files with their source
 *   bun run recipes progress          every link: finished, held with a reason, or still to do (--left lists those to do, --unread those not compared)
 *   bun run recipes misfits           what the format could not say cleanly, from every file
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import {
  applyChanges, buildEntry, citedNotes, eachBought, findRecipes, hashRecipes, isChoice, isMade, loadLive, loadOverlay, loadScraped, madeBy, plainText, readableText, savedRecipes, shoppingList, sourceSentences,
  type Bought, type LivePage, type Made, type Overlay, type Recipe,
} from './site/data.ts';
import './site/catalog.ts';
import { catalogErrors, findFood, FOODS, foodsIn, lineage, loadFoods, resetFoods } from './site/foods.ts';
import { findUnit, readAll, readAmount, readNumber } from './site/amount.ts';
import { CUP, grams, unclearForms } from './site/weights.ts';
import { plain, plainSentence, sentence } from './site/lines.ts';
import { parseLinksMarkdown } from './parseLinks.ts';

const links = (() => {
  const log = console.log;
  console.log = () => {};
  try { return parseLinksMarkdown(); } finally { console.log = log; }
})();

async function livePage(url: string): Promise<{ recipes: Recipe[]; text: string[] }> {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LinkHarbor/1.0; +https://github.com/jmandel/basted-pocket)' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  const html = await res.text();
  const json_ld_objects = [...html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].flatMap(m => {
    try { return [JSON.parse(m[1]!)]; } catch { return []; }
  });
  return { recipes: findRecipes({ json_ld_objects }), text: readableText(html) };
}

async function source(id: string, live: boolean, keep = false) {
  const link = links.find(l => l.id === id);
  if (!link) throw new Error(`No link in links.md has the id ${id}`);
  const data = loadScraped(id);
  const recipes = savedRecipes(id);
  if (live) {
    // Kept, so the recipe can still be compared with what was read when the page changes or disappears.
    const page = await livePage(link.original_url);
    mkdirSync('recipes/sources', { recursive: true });
    const saved: LivePage = { url: link.original_url, readOn: new Date().toISOString().slice(0, 10), recipes: page.recipes, text: page.text.join('\n').slice(0, 60000) };
    writeFileSync(`recipes/sources/${id}.json`, JSON.stringify(saved, null, 1) + '\n');
  }
  if (keep) {
    // For a page that refuses to be read again and was saved without recipe data: number the text that was saved.
    if (recipes.length || loadLive(id)) throw new Error('This link already has recipe data or a page that was read');
    const text = readableText(data?.main_html_content ?? '').join('\n') || plainText(data?.main_text_content);
    if (!text) throw new Error('Nothing was saved for this link');
    mkdirSync('recipes/sources', { recursive: true });
    const saved: LivePage = { url: link.original_url, readOn: String(data.scraping_timestamp ?? '').slice(0, 10), recipes: [], text };
    writeFileSync(`recipes/sources/${id}.json`, JSON.stringify(saved, null, 1) + '\n');
  }
  const entry = buildEntry(link, 0);
  // Under a comment, the next short line is usually who wrote it.
  const liveLines = (loadLive(id)?.text ?? '').split('\n').map(t => t.trim());
  const withNext = (t: string) => { const next = liveLines[liveLines.indexOf(t) + 1]; return next && next.length <= 40 && next.split(/\s+/).length < 4 ? `${t} [next line: ${next}]` : t; };
  console.log(JSON.stringify({
    id, url: link.original_url, title: entry.title, description: entry.description, tags: link.user_tags,
    sourceHash: hashRecipes(recipes), recipes,
    // The numbered sentences hold all of this when the recipe was saved or the page was read live, so it is not printed twice.
    ...(recipes.length ? {} : { savedText: readableText(data?.main_html_content ?? '').join('\n').slice(0, 60000) || plainText(data?.main_text_content) }),
    ...(loadLive(id) && { liveRead: loadLive(id)!.readOn, liveRecipes: recipes.length ? undefined : loadLive(id)!.recipes }),
    sentences: Object.fromEntries([...sourceSentences(id, recipes)].filter(([n]) => !/^(?:(page|live)\.\d+\.\d+|line\.\d+)$/.test(n)).map(([n, t]) => [n, n.startsWith('live.') ? withNext(t) : t])),
    readerNotes: Object.fromEntries(entry.notes.map((n, i) => [i + 1, `${n.author ?? 'no name'}: ${n.text}`])),
  }, null, 1));
}

function problems(id: string): string[] {
  const data = loadScraped(id);
  if (!data || data.scraping_status !== 'scraped') return ['page was never saved'];
  const recipes = findRecipes(data);
  if (!recipes.length) return ['no recipe data'];
  const found: string[] = [];
  for (const r of recipes) {
    if (!r.lines!.length) found.push('no ingredients');
    if (!r.steps.length) found.push('no steps');
    if (!r.totalMinutes) found.push('no time');
    else if (r.totalMinutes > 1440) found.push(`time over a day (${r.totalMinutes} min)`);
    if (!r.yield) found.push('no servings');
    if (r.steps.length === 1 && r.steps[0]!.instruction.length > 500) found.push('all steps in one block');
    const text = r.steps.map(s => s.instruction).join(' ').toLowerCase();
    const unused = r.lines!.filter(i => {
      const words = i.item.toLowerCase().replace(/\(.*?\)/g, '').split(',')[0]!.match(/[a-z]{4,}/g) ?? [];
      return words.length && !words.some(w => text.includes(w.replace(/(es|s)$/, '')));
    });
    if (unused.length >= 3) found.push(`${unused.length} ingredients the steps never mention`);
  }
  return [...new Set(found)];
}

const AMOUNT = /\d+\s*[½¼¾⅓⅔⅛⅜⅝⅞]|[½¼¾⅓⅔⅛⅜⅝⅞]|\d+\s+\d+\/\d+|\d+\/\d+|\d*\.\d+|\d+/g;
const UNIT = /^[\s-]*(teaspoons?|tsps?|tablespoons?|tbsps?|tbs|cupfuls?|cups?|fluid ounces?|fl\.? oz\.?|ounces?|oz|pounds?|lbs?|grams?|g|kilograms?|kg|millilit(?:er|re)s?|ml|liters?|litres?|l|quarts?|pints?|inch(?:es)?|["”″]|centim(?:eter|etre)s?|cm|mm|(?:[°º]|degrees)\s?(?:celsius|fahrenheit|[CF](?![a-z]))|[°º]|[CF]|degrees?|minutes?|mins?|hours?|hrs?|seconds?|secs?|days?)(?![a-z])/i;
const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty-five': 45 };

/** "two and a half hours" and "an hour" as digits, so times written in words are compared too. */
const digits = (s: string) => s
  .replace(/\ban? (minute|hour|day) or (?:so|two)\b/gi, '1 or 2 $1s')
  .replace(/\bthree[- ]quarters of an? /gi, '3/4 ')
  .replace(/\b(?:the|an) (?:remaining|extra|additional|other) (?=(?:teaspoon|tablespoon|cup)\b)/gi, '1 ')
  .replace(/[\u200b-\u200d\ufeff]/g, '').replace(/⁄/g, '/')
  .replace(/\b(?:an? |the (?:remaining|other) )?(teaspoon|tablespoon|cup) and a (half|quarter|third)\b/gi, (_, u, f) => `1 ${({ half: '1/2', quarter: '1/4', third: '1/3' } as Record<string, string>)[f.toLowerCase()]} ${u}s`)
  .replace(/^([\d½¼¾][\d/ ½¼¾]*) C (?=[A-Z])/, '$1 cups ')
  .replace(/([\d½¼¾⅓⅔]) ?T\b/g, '$1 tablespoons').replace(/(\d) ?gr\b/g, '$1 g')
  .replace(/\ban hour and (?:a )?half\b/gi, '1 1/2 hours')
  .replace(/\ban? (teaspoon|tablespoon|cup) or two\b/gi, '1 to 2 $1s')
  .replace(/\ba (?=\d[\d/ ½¼¾]*-(?:inch|cm) (?:piece|knob|stick))/gi, '1 x ')
  .replace(/\b(one|two|three|four) (?=(?:[½¼¾⅓⅔⅛]|\d\/\d)-(?:ounce|pound|inch))/gi, '$1 x ')
  .replace(/(?<!half )\ban inch\b/gi, '1 inch')
  .replace(/([\d½¼¾⅓⅔]) (?:heaping|heaped|rounded|level|scant|loosely packed|lightly packed|firmly packed|packed|loose) (?=tea|table|tsp|tbsp|cup)/gi, '$1 ')
  .replace(/\b(\d{2,}) ?[x×*] ?(?=\d+ ?cm)/gi, '$1 cm x ')
  .replace(/(\d)[oº] ?([CF])\b/g, '$1°$2')
  .replace(/\bhalf an inch\b/gi, '1/2 inch')
  .replace(/(\d) \((?:packed|loosely packed|heaping|scant)\) /gi, '$1 ')
  .replace(/\b(\d+)-(?=\d\/\d|[½¼¾⅓⅔⅛⅜⅝⅞])/g, '$1 ')
  .replace(/℉/g, '°F').replace(/℃/g, '°C').replace(/[- ]degrees? ?([CF])\b/g, '°$1')
  .replace(/^(\d\S*) (\w+) ([^(]*)\(up to (\d\S*) \2\)/, '$1 to $4 $2 $3')
  .replace(/[’'′]{2}/g, '”')
  .replace(/\b(?:an|1|one) hour and a half\b/gi, '1 1/2 hours')
  .replace(/\b(one|two|three|four|five|six|\d+)[ -]and[ -](a[ -]|one[ -])?(half|quarter|third|three[ -]quarters?|two[ -]thirds?)s?(?=[ -])/gi, (m, n, _, f) => `${n} ${({ half: '1/2', quarter: '1/4', third: '1/3', 'three quarter': '3/4', 'two third': '2/3' } as Record<string, string>)[f.toLowerCase().replace('-', ' ').replace(/s$/, '')] ?? m}`)
  .replace(/(\d) ?°(?= ?(?:to|or|-|–) ?\d+ ?° ?([CF]))/g, '$1°$2')
  .replace(/(\d)[- ]?in\b(?=[- ](?:round|square|deep|wide|long|thick|springform|cake|pie|tart|loaf|pan|skillet|tin|piece|dish|diameter|by|x)|[.,)/]|$)/gi, '$1 inch')
  .replace(/(\d) and (?=\d+ ?(?:°|degrees))/g, '$1 to ')
  .replace(/\b(forty-five|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty|forty)\b/gi, w => String(NUMBER_WORDS[w.toLowerCase()]))
  .replace(/(\d+)[ -]and[ -]a[ -]half\b/gi, '$1 1/2')
  .replace(/\b(?:half an|a half) hour\b/gi, '30 minutes')
  .replace(/(\d+) hours?,? (?:and )?30 minutes?\b/gi, '$1 1/2 hours')
  .replace(/\b(?:an? )?(half|third|quarter|eighth)(?:[- ]|(?: of)? an? )(?=(?:teaspoon|tablespoon|cup|pound)s?\b)/gi, (_, f) => ({ half: '1/2 ', third: '1/3 ', quarter: '1/4 ', eighth: '1/8 ' })[f.toLowerCase() as 'half'])
  .replace(/\b(?:an?|another|1 more) (?=(?:hour|minute|tablespoon|teaspoon|cup)\b)/gi, '1 ')
  .replace(/(\d) more (?=[a-z])/gi, '$1 ');
/** Whether a line has a food's name as a word of its own: "pea" is in "peas" but not in "peanut". Names come without their final s. */
const says = (line: string, name: string) => new RegExp(`(?<![a-z])${name.replace(/[^a-z0-9 ]/g, '.')}(?:e?s)?(?![a-z])`).test(line);
const letters = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const key = (s: string) => readNumber(s.trim().replace(/\s+/g, ' ')).toFixed(2);
const numbers = (s: string) => new Set((digits(s).match(AMOUNT) ?? []).map(key));
const TIMES: Record<string, string> = { min: 'minute', hr: 'hour', sec: 'second' };
/** One name per unit. A bare "degrees" is Fahrenheit, and Celsius is a different unit. */
function unitName(text: string): string {
  if (/^(?:[°º]|degrees)?\s?C(?:elsius)?$/i.test(text)) return '°C';
  if (/^(?:(?:[°º]|degrees)\s?(?:F(?:ahrenheit)?)?|degree|F)$/i.test(text)) return '°F';
  if (/^fl/i.test(text)) return 'fluid ounce';
  if (/^cup/i.test(text)) return 'cup';
  if (/^centi/i.test(text)) return 'cm';
  if (/^milli/i.test(text)) return 'ml';
  if (/^kilo/i.test(text)) return 'kg';
  if (/^["”″]$/.test(text)) return 'inch';
  const one = text.toLowerCase().replace(/s$/, '');
  return findUnit(text)?.one ?? findUnit(one)?.one ?? TIMES[one] ?? one;
}
/** Amounts, temperatures and times: numbers followed by a unit, including the first of "4 to 5 minutes". */
function measured(s: string): Array<{ n: string; text: string }> {
  const line = digits(s);
  return [...line.matchAll(AMOUNT)].flatMap(m => {
    const after = line.slice(m.index! + m[0].length);
    const unit = after.match(UNIT) ?? after.replace(/^[\s-]*(?:to|or|by|[x×](?=[^a-z]*(?:inch|in\b|["”″]))|-|–)[\s-]*[\d/.½¼¾⅓⅔⅛⅜⅝⅞]+(?:\s?(?:\d\/\d|[½¼¾⅓⅔⅛⅜⅝⅞]))?/, '').match(UNIT);
    return unit ? [{ n: `${key(m[0])} ${unitName(unit[1]!)}`, text: `${m[0]} ${unit[1]}` }] : [];
  });
}

const strings = (o: unknown): string[] => (typeof o === 'string' ? [plainSentence(o)] : o && typeof o === 'object' ? Object.values(o).flatMap(strings) : []);

/** Whether rows add up to the source lines. Undefined when their units cannot be compared, which says nothing either way. */
function totalsAgree(lines: string[], rows: Bought[]): boolean | undefined {
  const add = (all: Array<string | undefined>) => {
    let total = 0;
    let measure: string | undefined;
    for (const text of all) {
      for (const a of (text && readAll(text)) || [undefined]) {
        for (const p of a?.parts ?? [undefined]) {
          const kind = !p ? undefined : p.unit?.ml ? 'volume' : p.unit?.g ? 'weight' : `${p.size ?? ''} ${p.unit?.one === 'clove' ? '' : p.unit?.one ?? ''}`; // "9 garlic cloves" and "6 cloves" both count cloves
          if (!p || !kind || (measure && measure !== kind)) return undefined;
          measure = kind;
          total += ((p.low + p.high) / 2) * (p.unit?.ml ?? p.unit?.g ?? 1);
        }
      }
    }
    return measure ? { total, measure } : undefined;
  };
  const want = add(lines.map(l => leadingAmount(l)));
  const got = add(rows.filter(r => r.qty).map(r => r.qty));
  // A tablespoon is not exactly 15 ml, so a split may be a little off.
  if (!want || !got || want.measure !== got.measure) return undefined;
  return Math.abs(got.total - want.total) / want.total < 0.08;
}

/** The amount a source line starts with, as far as it can be read: "1 1/2 cups" of "1½ cups/200 grams flour". */
function leadingAmount(line: string): string | undefined {
  const words = digits(line).replace(/([½¼¾⅓⅔⅛⅜⅝⅞\d])(?=[a-z])/gi, '$1 ').replace(/\//g, (m, i, all) => (/\d$/.test(all.slice(0, i)) && /^\/\d/.test(all.slice(i)) ? m : ' / ')).split(/\s+/);
  for (let n = Math.min(8, words.length); n > 0; n--) if (readAmount(words.slice(0, n).join(' '))) return words.slice(0, n).join(' ');
  return undefined;
}

const FIELDS = {
  file: ['id', 'sourceHash', 'basis', 'title', 'description', 'totalMinutes', 'yield', 'corrections', 'incomplete', 'full', 'misfits', 'readersSkipped', 'recipes'],
  recipe: ['name', 'yield', 'totalMinutes', 'steps', 'buy', 'equipment', 'before', 'notes', 'readers'], whole: ['qty', 'also', 'item', 'note', 'gives', 'part'],
  tool: ['item', 'qty', 'grows', 'note'],
  finding: ['says', 'tried', 'said', 'against', 'change'], change: ['step', 'recipe', 'minutes', 'addStep', 'removeStep', 'makes', 'replace', 'item', 'set', 'remove', 'add'],
  step: ['id', 'part', 'title', 'optional', 'instruction', 'during', 'minutes', 'ingredients', 'asides', 'makes', 'source'],
  advice: ['title', 'text', 'source'], aside: ['kind', 'text'],
  misfit: ['source', 'problem', 'did'], minutes: ['active', 'wait', 'atLeast', 'per'], food: ['qty', 'also', 'fixed', 'item', 'note', 'optional', 'unclear', 'recipe'], choice: ['or', 'mix', 'also', 'note', 'optional'], made: ['from', 'qty', 'also', 'note', 'optional'],
};

/** `look` holds questions for the rereader. They do not fail a file. */
interface Result { errors: string[]; unknownFoods: string[]; look: string[] }

function check(overlay: Overlay, id: string): Result {
  const errors: string[] = [];
  const look: string[] = [];
  const unknown = new Set<string>();
  const fields = (o: object, kind: keyof typeof FIELDS, where: string) => {
    for (const k of Object.keys(o)) if (!FIELDS[kind].includes(k)) errors.push(`${where} has an unknown field "${k}"`);
  };
  fields(overlay, 'file', 'the file');
  for (const m of overlay.misfits ?? []) {
    fields(m, 'misfit', 'a misfit');
    if (!m.source || !m.problem || !m.did) errors.push('a misfit needs source, problem and did');
  }
  const amountsOf = (i: { qty?: string; also?: string | string[]; note?: string }, where: string, share?: RegExp) => {
    for (const a of [i.qty ?? [], i.also ?? []].flat()) if (!readAmount(a) && !share?.test(a)) errors.push(`${where}: "${a}" is not an amount the site can read`);
    if (/\bor \d+\b(?! percent|%)/.test(i.note ?? '')) errors.push(`${where}: "${i.note}" has another amount in a note; use "also" for the same food, "or" for a different one`);
    else if (/\d ?-?(?:teaspoons?|tablespoons?|cups?|ounces?|pounds?|g|kg|ml|liters?)\b(?! (?:per|for each|for every)\b)/.test(i.note ?? '')) errors.push(`${where}: "${i.note}" has an amount in a note; put it in "also"`);
  };
  /** Volumes and weights in a sentence are marked, so the site knows whether they scale. */
  const marked = (text: string, where: string) => {
    for (const p of sentence(text)) {
      if (p.amount && !readAmount(p.amount.text)) errors.push(`${where}: "{${p.amount.text}}" is not an amount the site can read`);
      const loose = p.text?.match(/(?:\d|[½¼¾⅓⅔⅛]) ?(?:teaspoons?|tablespoons?|cups?|fluid ounces?|ounces?|pounds?|quarts?|pints?|g|kg|ml|liters?)\b/);
      if (loose) errors.push(`${where}: mark the amount in "${p.text!.trim()}" as {…} if it scales or {=…} if it does not`);
    }
  };
  if (overlay.id !== id) errors.push(`id is "${overlay.id}" but the file is ${id}.json`);
  if (!links.some(l => l.id === id)) errors.push('no link in links.md has this id');
  if (!overlay.recipes) return { errors, unknownFoods: [], look };
  const scraped = savedRecipes(id);
  const live = loadLive(id);
  if (overlay.sourceHash !== hashRecipes(scraped)) errors.push(`sourceHash should be ${hashRecipes(scraped)}; the saved page changed or the hash is missing`);
  if (!scraped.length && !(overlay.basis && live)) errors.push('no recipe was scraped, so it needs "basis" and the page kept by `source --live`');
  else if (overlay.basis && !live) errors.push('"basis" says the page was read, but no copy was kept by `source --live`');

  for (const r of overlay.recipes) {
    const at = overlay.recipes.length > 1 ? `${r.name}: ` : '';
    fields(r, 'recipe', at || 'the recipe');
    for (const w of r.buy ?? []) {
      const where = `${at}buy "${w.item}"`;
      fields(w, 'whole', where);
      if (!readAmount(w.qty ?? '')) errors.push(`${where}: "${w.qty}" is not an amount the site can read`);
      if (!findFood(w.item)) unknown.add(w.item);
      const rows = r.steps.flatMap(s => s.ingredients ?? []).flatMap(i => (isMade(i) || isChoice(i) ? [] : [i.item]));
      for (const g of w.gives ?? []) if (!rows.includes(g)) errors.push(`${where} gives "${g}", which no step lists`);
      if (!w.gives?.length) errors.push(`${where} has to say what it gives`);
    }
    const ids = new Set<string>();
    const made = new Map<string, boolean>();
    for (const t of r.equipment ?? []) {
      fields(t, 'tool', `${at}equipment`);
      if (!t.item) errors.push(`${at}a piece of equipment has no item`);
      if (t.qty && !readAmount(t.qty)) errors.push(`${at}equipment: "${t.qty}" is not an amount the site can read`);
    }
    r.steps.forEach((step, n) => {
      const where = `${at}step ${n + 1}`;
      fields(step, 'step', where);
      if (step.minutes) fields(step.minutes, 'minutes', `${where} minutes`);
      if (!step.id || !step.title) errors.push(`${where} needs an id and a title`);
      if (ids.has(step.id!)) errors.push(`${where} repeats the id "${step.id}"`);
      if (step.during && !ids.has(step.during)) errors.push(`${where} is during "${step.during}", which is not an earlier step`);
      marked(step.title ?? '', where);
      marked(step.instruction, where);
      for (const a of step.asides ?? []) {
        fields(a, 'aside', where);
        if (!['or', 'repeat', 'careful', 'know'].includes(a.kind)) errors.push(`${where} has an aside of an unknown kind "${a.kind}"`);
        marked(a.text ?? '', where);
      }
      if (/\b(?:next|previous|last|above|earlier) step\b|\bas (?:above|before)\b/i.test(step.instruction)) look.push(`${where}: "${step.instruction.match(/[^.]*\b(?:next|previous|last|above|earlier) step\b[^.]*|[^.]*\bas (?:above|before)\b[^.]*/i)![0].trim()}" should name the step or write it out`);
      if (/\bsteps? \d/i.test(step.instruction)) errors.push(`${where} mentions a step by number; use its title`);
      for (const i of step.ingredients ?? []) {
        if (isMade(i)) {
          fields(i, 'made', where);
          amountsOf(i, where, /^(?:half|a third|two-thirds|a quarter|three-quarters|the rest|some)$/);
          if (!made.has(i.from)) errors.push(`${where} uses "${i.from}", which no earlier step makes`);
          made.set(i.from, true);
          continue;
        }
        if (isChoice(i)) {
          fields(i, 'choice', where);
          if (i.or.flat().some(o => !('item' in o))) { errors.push(`${where} has a choice with something other than a food; list what an earlier step made as a row of its own, both optional`); continue; }
          amountsOf(i, where);
          if (i.mix && !['all', 'any'].includes(i.mix)) errors.push(`${where} has a mix of an unknown kind "${i.mix}"`);
          if (i.mix && new Set(eachBought(i).map(b => b.qty)).size > 1) errors.push(`${where}: the options of a mix share one amount`);
          if (i.or.length < 2) errors.push(`${where} has a choice with only one option`);
          const options = i.or.map(o => [o].flat().map(b => `${findFood(b.item) ?? b.item} ${b.qty ? b.note ?? '' : ''}`).join('+'));
          if (new Set(options).size < options.length) errors.push(`${where} offers the same food twice; put the difference in a note`);
        }
        for (const b of eachBought(i)) {
          fields(b, 'food', where);
          amountsOf(b, where);
          if (!b.item) errors.push(`${where} has an ingredient without an item`);
          else if (!findFood(b.item)) unknown.add(b.item);
          const choices = FOODS[findFood(b.item ?? '') ?? '']?.choose;
          if (choices && !b.unclear) errors.push(`${where}: "${b.item}" could be ${choices.map(c => FOODS[c]!.name).join(' or ')}; use the one the source means, or "unclear": true if nothing settles it`);
          if (b.unclear && !choices) errors.push(`${where}: "${b.item}" is not unclear; the catalog has only one`);
          const forms = unclearForms(b);
          if (forms.length) errors.push(`${where}: a cup of ${b.item} depends on how it is cut or packed; say which in the note: ${forms.join(', ')}`);
          if (b.recipe && !links.some(l => l.id === b.recipe)) errors.push(`${where}: ${b.item} names a saved recipe that does not exist, ${b.recipe}`);
          if (/^\d/.test(b.item ?? '')) errors.push(`${where}: put the amount of "${b.item}" in qty`);
        }
      }
      for (const name of madeBy(step)) {
        if (made.has(name)) errors.push(`${where} makes "${name}", but so does an earlier step`);
        made.set(name, false);
      }
      ids.add(step.id!);
    });
    for (const step of r.steps) if (/(?:^|[.;,] |\band )(?:bake|roast)\b(?! in\b)/i.test(step.instruction) && !/\boven\b|\brack\b|\bbroiler\b|\bgrill\b/i.test(step.instruction)) look.push(`"${step.title}" bakes or roasts; do the words say to put it in the oven?`);
    r.steps.forEach((step, n) => {
      // Someone who measured from the list at the top has all of it in front of them.
      const later = new Set(r.steps.slice(n + 1).filter(s => s.part === step.part).flatMap(s => s.ingredients ?? []).flatMap(i => (isMade(i) ? [] : eachBought(i).filter(b => b.qty).map(b => b.item))));
      const shared = [...new Set((step.ingredients ?? []).flatMap(i => (isMade(i) ? [] : eachBought(i).filter(b => b.qty && later.has(b.item)).map(b => b.item))))].filter(b => !/\b(?:salt|pepper|water)$/.test(b));
      const said = shared.filter(b => !new RegExp(`(?:\\}|half|halves|third|thirds|quarter|some|part|most|rest|remaining|each|more|all but) ?(?:of |each )*(?:of )?(?:the )?[a-z ,'’-]*${b.toLowerCase().split(' ').at(-1)!.replace(/s$/, '')}`, 'i').test(step.instruction));
      if (said.length) look.push(`"${step.title}" uses only part of the ${said.join(' and ')}, and a later step uses more; do the words say so?`);
    });
    for (const [name, used] of made) if (!used) errors.push(`${at}"${name}" is made but never used`);
  }

  const corrected = numbers((overlay.corrections ?? []).join(' '));
  const inCorrections = new Set(measured((overlay.corrections ?? []).join(' ')).map(m => m.n));
  const names = (item: string) => {
    const food = findFood(item);
    const all = food ? lineage(food).flatMap(k => [FOODS[k]!.name, FOODS[k]!.plural ?? '', ...(FOODS[k]!.aka ?? [])]) : [];
    return [item, ...all].filter(Boolean).flatMap(n => [n, n.replace(/^(fresh|ground|fine|dried|light|dry|whole|large|white|black|plain|ready-made) /i, '')]).map(n => n.toLowerCase().replace(/[’‘]/g, "'").replace(/ \(.*/, '').replace(/s$/, ''));
  };
  const ownNames = (item: string) => {
    const f = FOODS[findFood(item) ?? ''];
    return [item, f?.name, f?.plural, ...(f?.aka ?? [])].filter(n => n !== undefined).map(n => n.toLowerCase().replace(/[’‘]/g, "'").replace(/ \(.*/, '').replace(/s$/, ''));
  };
  // Pages with several recipes are compared one recipe at a time when the file has the same ones.
  // When the saved data has only some of a page's recipes, each is compared with the written one whose foods its lines name most.
  const like = (r: Recipe) => {
    const score = (w: Recipe) => r.lines!.filter(l => w.steps.some(s => s.ingredients?.some(i => !isMade(i) && eachBought(i).some(b => names(b.item).some(n => l.item.toLowerCase().includes(n)))))).length;
    return overlay.recipes!.reduce((best, w) => (score(w) > score(best) ? w : best));
  };
  const matched = scraped.map(like);
  // A file based on the live page is compared with that; the saved list it replaces was damaged.
  const pairs = overlay.basis && live && scraped.length ? [] : scraped.length === overlay.recipes.length ? scraped.map((r, n) => ({ source: [r], written: [overlay.recipes![n]!] }))
    : scraped.length < overlay.recipes.length && new Set(matched).size === scraped.length ? scraped.map((r, n) => ({ source: [r], written: [matched[n]!] }))
    : [{ source: scraped, written: overlay.recipes }];
  for (const { source, written } of pairs) {
    const rows = written.flatMap(r => r.steps.flatMap(s => (s.ingredients ?? []).map(i => ({ i, part: s.part })))).flatMap(({ i, part }) => (isMade(i) ? [] : eachBought(i).map(b => ({ b, part, group: i, choice: isChoice(i) ? { also: i.also, note: i.note, optional: i.optional } : undefined }))));
    const totals = written.flatMap(shoppingList).flatMap(eachBought);
    const linesOf = new Map<string, string[]>();
    // Each source line has to turn up as its own food with its own amounts. A second amount in
    // brackets or after a slash may be left out, since it says the same thing again.
    // One line can name two foods, "3 eggs plus 2 egg yolks", and each is then a line of its own.
    const lines = source.flatMap(r => r.lines!).flatMap(({ item }) => {
      const pieces = item.split(/,?\s+(?:plus|and|(?:then )?(?:stirred into|dissolved in|mixed with|beaten with|soaked in|whisked with|rehydrated in|with))\s+(?=[\d½¼¾⅓⅔⅛])/);
      return pieces.length > 1 && pieces.every(p => foodsIn(p).length) ? pieces : [item];
    });
    const buys = written.flatMap(r => r.buy ?? []);
    const boughtFrom = new Map<(typeof buys)[number], string[]>();
    const matchedBuys = new Set<(typeof buys)[number]>();
    for (const item of lines) {
      if (/^(?:special )?equipment\b/i.test(item)) continue;
      const line = item.toLowerCase().replace(/[’‘]/g, "'").replace(/\b(\d+)-(?=\d\/\d|[½¼¾⅓⅔⅛⅜⅝⅞])/g, '$1 ');
      // A row's own names count before those of the broader foods above it, so dried sage does not claim the fresh sage.
      // What comes before the first comma is the food; "egg, beaten with water" is not water.
      const head = line.split(',')[0]!;
      const named = rows.some(r => names(r.b.item).some(n => says(head, n))) ? head : line;
      const fits = (b: Bought) => Math.max(0, ...names(b.item).filter(n => says(named, n)).map(n => n.length + (ownNames(b.item).includes(n) ? 100 : 0)));
      // A line for something split into several rows is compared with what the file says to buy.
      const first = leadingAmount(item);
      const whole = first && readAmount(first)?.parts.some(p => p.unit?.ml || p.unit?.g) ? undefined : buys.find(w => foodsIn(item).some(k => [w.item, ...w.gives].some(g => findFood(g) === k)));
      if (whole) {
        const mentioned = numbers(JSON.stringify([whole, rows.filter(r => whole.gives.includes(r.b.item)).map(r => r.b), written.flatMap(r => r.steps).map(s => s.instruction)]));
        const lost = [...numbers(line)].filter(n => !mentioned.has(n) && !corrected.has(n));
        if (lost.length) look.push(`"${item}" has ${lost.map(Number).join(' and ')}, which neither "buy" nor the rows it gives say`);
        matchedBuys.add(whole);
        if (first && ![...numbers(whole.qty)].every(n => numbers(source.flatMap(r => r.lines!).find(l => l.item.includes(item))?.item ?? line).has(n))) boughtFrom.set(whole, [...(boughtFrom.get(whole) ?? []), item]);
        continue;
      }
      // Between two forms the line could mean, the row with the line's own amount is the likelier.
      const same = (b: Bought) => Number(!!first && !!b.qty && [...numbers(b.qty)].join() === [...numbers(first)].join());
      const found = rows.map(r => ({ r, fit: fits(r.b) })).sort((a, b) => b.fit - a.fit || same(b.r.b) - same(a.r.b))[0];
      if (!found?.fit) { errors.push(`no step uses: "${item}"`); continue; }
      const food = findFood(found.r.b.item) ?? found.r.b.item;
      if (/\bor\b/.test(line) && !/\b(?:such as|like|preferably|or (?:an)?other)\b/.test(line)) {
        const listed = new Set(rows.flatMap(r => lineage(findFood(r.b.item) ?? '')));
        const missing = foodsIn(item.replace(/\([^)]*\)/g, ' ')).filter(k => !listed.has(k) && !FOODS[k]!.choose?.some(c => listed.has(c)));
        if (missing.length) look.push(`"${item}" also names ${missing.map(k => FOODS[k]!.name).join(' and ')}; is that an option no row offers?`);
      }
      linesOf.set(food, [...(linesOf.get(food) ?? []), item]);
      // On several lines, only the total can be judged. Otherwise the line's own amounts have to be there, with their units.
      if (lines.filter(l => fits(found.r.b) && l !== item && names(found.r.b.item).slice(0, 1).some(n => l.toLowerCase().includes(n))).length) continue;
      const mine = [rows.filter(r => fits(r.b) || r.group === found.r.group), totals.filter(fits)];
      const have = numbers(JSON.stringify(mine));
      const haveUnits = new Set(strings(mine).flatMap(measured).map(m => m.n));
      // How long to soak something is said in a step's words.
      const spokenOf = numbers(written.flatMap(r => r.steps).map(s => s.instruction).join(' '));
      const needed = line.replace(/\d+(?: ?(?:to|or|-|–) ?\d+)? (?:minutes?|hours?|days?)\b/g, t => ([...numbers(t)].every(n => spokenOf.has(n)) ? ' ' : t)).replace(/\([^)]*\)/g, ' ').replace(/([a-z])\s*\/\s*\d[\d\s/.½¼¾⅓⅔]*[a-z]+/g, '$1 ');
      const lost = [...new Set([
        ...(needed.match(AMOUNT) ?? []).filter(n => !have.has(key(n)) && !corrected.has(key(n))),
        ...measured(needed).filter(m => !haveUnits.has(m.n) && !inCorrections.has(m.n)).map(m => m.text),
      ])];
      const split = rows.filter(r => findFood(r.b.item) === food).map(r => r.b);
      if (lost.length && !(split.length > 1 && leadingAmount(item) && (totalsAgree([item], split) || totalsAgree([item, ...[...item.matchAll(/\bplus (?=[\d½¼¾⅓⅔⅛])/gi)].map(m => item.slice(m.index! + m[0].length))], split)))) errors.push(`${lost.join(' and ')} is missing or changed: "${item}"`);
    }
    for (const [whole, from] of boughtFrom) if (totalsAgree(from, [whole]) === false) ((overlay.corrections ?? []).some(c => names(whole.item).some(n => c.toLowerCase().includes(n))) ? look : errors).push(`"buy" says ${whole.qty} ${whole.item}, but the source says ${from.map(l => `"${l}"`).join(' and ')}`);
    for (const [food, lines] of linesOf) {
      const mine = rows.filter(r => (findFood(r.b.item) ?? r.b.item) === food).map(r => r.b);
      // A second amount may be left out, but when it is given it has to be this food's.
      const inLines = numbers([...lines, ...[...sourceSentences(id, scraped)].filter(([n]) => /^(page|live)\./.test(n)).map(([, t]) => t)].join(' '));
      for (const b of mine) for (const n of numbers([b.also ?? []].flat().join(' '))) if (!inLines.has(n) && mine.length <= lines.length) errors.push(`${[b.also].flat().join(', ')} of ${b.item} is not in: ${lines.map(l => `"${l}"`).join(', ')}`);
      const inChoice = rows.some(r => r.choice && mine.includes(r.b));
      // Water or oil that only a step mentions is a row too, but not part of the listed amount.
      const inSteps = new Set(source.flatMap(r => r.steps).flatMap(s => measured(s.instruction)).map(m => m.n));
      const covered = new Set(rows.filter(r => [...matchedBuys].some(w => w.gives.includes(r.b.item) && (!w.part || w.part === r.part))).map(r => r.b));
      const listed = [mine, mine.filter(b => !covered.has(b)), ...mine.filter(b => b.qty && measured(b.qty).some(m => inSteps.has(m.n))).map(x => mine.filter(b => b !== x))];
      // "70g butter, plus 15g extra" is 85 g in all.
      const extra = lines.flatMap(l => [l, ...[...l.matchAll(/\bplus (?:an extra )?(?=[\d½¼¾⅓⅔⅛])/gi)].map(m => l.slice(m.index! + m[0].length))]);
      const agree = totalsAgree(lines, mine) === false ? (listed.some(l => totalsAgree(lines, l) === true || totalsAgree(extra, l) === true) ? true : false) : totalsAgree(lines, mine);
      const here = new Set(strings([mine, written.flatMap(r => r.steps.flatMap(s => s.ingredients ?? [])).filter(isMade), totals.filter(t => (findFood(t.item) ?? t.item) === food)]).flatMap(measured).map(m => m.n));
      const gone = agree === undefined && lines.length > 1 ? lines.flatMap(l => measured(leadingAmount(l) ?? '')).filter(m => !here.has(m.n)) : [];
      if (gone.length) errors.push(`${gone.map(m => m.text).join(' and ')} of ${mine[0]!.item} is missing or changed`);
      if (!inChoice && agree === false) {
        const explained = names(mine[0]!.item).some(n => [...(overlay.corrections ?? []), ...(overlay.misfits ?? []).map(m => m.source)].join(' ').toLowerCase().includes(n));
        (explained ? look : errors).push(`the amounts of ${mine[0]!.item} do not add up to: ${lines.map(l => `"${l}"`).join(', ')}${explained ? '; does the correction explain it?' : ''}`);
      }
      const optional = (i: Bought | { optional?: boolean }) => !!i.optional;
      const extras = rows.filter(r => mine.includes(r.b)).map(r => optional(r.b) || !!r.choice?.optional);
      if (lines.length === 1 && (/\boptional\b/i.test(lines[0]!) ? !extras.includes(true) : !extras.includes(false))) {
        // The word can be in a heading, which the saved lines lose.
        const headed = !/\boptional\b/i.test(lines[0]!) && /\boptional\b/i.test([...sourceSentences(id, scraped).values()].join(' '));
        (headed ? look : errors).push(`"optional" does not match the source: "${lines[0]}"`);
      }
    }
  }
  // Nothing the source never names, and no other yield or time without saying why.
  const everything = [scraped.flatMap(r => [...r.lines!.map(l => l.item), ...r.steps.map(s => s.instruction)]), live?.text ?? '', readableText(loadScraped(id)?.main_html_content ?? ''), ...sourceSentences(id, scraped).values()].flat().join(' ').toLowerCase().replace(/[’‘]/g, "'");
  for (const b of overlay.recipes.flatMap(r => r.steps.flatMap(s => s.ingredients ?? [])).flatMap(i => (isMade(i) ? [] : eachBought(i)))) {
    // "French or helda beans" names French beans.
    const plainWord = (w: string) => w.replace(/[^a-z']/g, '.');
    const spaced = everything.replace(/([a-z])-(?=[a-z])/g, '$1 ');
    const apart = (n: string) => { const w = n.split(' ').map(plainWord); return w.length > 1 && new RegExp(`\\b${w.slice(0, -1).join(' ')}(?: [a-z-]+)?(?: (?:or|and)|,[^.]{0,60}? (?:or|and)) [a-z -]{0,25}${w.at(-1)}|${w.at(-1)}(?:e?s)? \\((?:optionally )?${w.slice(0, -1).join(' ')}\\b`).test(everything); };
    if (!names(b.item).some(n => everything.includes(n) || spaced.includes(n.replace(/-/g, ' ')) || apart(n) || (/ green$/.test(n) && everything.includes(n.replace(/ green$/, '')))) && !(overlay.corrections ?? []).some(c => c.includes(b.item))) errors.push(`the source never names ${b.item}`);
  }
  if (scraped.length === overlay.recipes.length) {
    scraped.forEach((s, n) => {
      const w = overlay.recipes![n]!;
      const explained = (overlay.corrections ?? []).join(' ');
      if (s.yield && [...numbers(s.yield)].join() !== [...numbers(w.yield ?? '')].join() && !/serv|makes|yield/i.test(explained)) errors.push(`yield is "${w.yield}" but the source says "${s.yield}"`);
      if (s.totalMinutes && s.totalMinutes !== w.totalMinutes && !/minute|hour|time/i.test(explained)) errors.push(`totalMinutes is ${w.totalMinutes} but the source says ${s.totalMinutes}`);
    });
  }

  // Every sentence of the source belongs to a step or to the notes, so no cue or warning is dropped unnoticed.
  const original = sourceSentences(id, scraped);
  const carried = new Set<string>();
  for (const r of overlay.recipes) {
    for (const x of [...r.steps, ...(r.notes ?? []), ...(r.before ?? [])]) {
      if (typeof x !== 'object') { errors.push(`a note has to be { "text", "source" }: "${x}"`); continue; }
      const where = 'text' in x ? 'a note' : `"${x.title}"`;
      if ('text' in x) fields(x, 'advice', where);
      if (!x.source?.length) errors.push(`${where} does not say which source sentences it carries`);
      for (const n of x.source ?? []) {
        if (!original.has(n)) errors.push(`${where}: the source has no sentence ${n}`);
        carried.add(n);
      }
    }
  }
  if (scraped.length) for (const [n, text] of original) if (!carried.has(n) && !/^(intro|page|live|line)\./.test(n)) errors.push(`no step carries sentence ${n}: "${text}"`);

  // Amounts, temperatures and times in the source's steps have to survive, and nothing may be made
  // up. Both compare a number together with its unit; sums and remainders of a split food are fine.
  const all = overlay.recipes.flatMap(r => r.steps.flatMap(s => s.ingredients ?? [])).flatMap((i): Array<Bought | Made> => (isMade(i) ? [i] : eachBought(i)));
  const totals = overlay.recipes.flatMap(shoppingList).flatMap(eachBought);
  const units = (o: unknown) => new Set(strings(o).flatMap(measured).map(m => m.n));
  // Fan and gas settings can be left out of our wording; the original keeps them. So can a second amount after a slash.
  const stepText = (t: string) => t.replace(/(\d ?[°º]?C) ?\(\d+ ?[°º]?C\)/g, '$1').replace(/\d+ ?[°º]?C fan\b|\bfan ?\d+ ?[°º]?C?/gi, '').replace(/\bgas(?: mark)? \d/gi, '').replace(/([a-z])\/\d[\d\s/.½¼¾⅓⅔]*(?:grams?|g|ml|milliliters?|ounces?)\b/gi, '$1');
  const known = units([...[...sourceSentences(id, scraped)].filter(([n]) => n.startsWith('intro.')).map(([, t]) => t), scraped, live?.recipes, live?.text, overlay.corrections, readableText(loadScraped(id)?.main_html_content ?? '')]);
  const foodOf = (i: (typeof all)[number]) => ('item' in i ? findFood(i.item) ?? i.item : i.from);
  for (const i of all) {
    if (all.filter(x => foodOf(x) === foodOf(i)).length > 1) continue;
    for (const { n, text } of [i.qty ?? [], i.also ?? []].flat().flatMap(measured)) if (!known.has(n)) errors.push(`${text} of ${'item' in i ? i.item : i.from} is not in the source`);
  }
  // Each step is compared with the very sentences it cites, so a number cannot move to another step.
  const parts = overlay.recipes.flatMap(r => [...r.steps, ...(r.notes ?? []), ...(r.before ?? [])]).filter(x => typeof x === 'object');
  const anywhere = units([...original].filter(([n]) => !n.startsWith('line.')).map(([, t]) => t));
  for (const x of parts) {
    const where = 'text' in x ? 'a note' : `"${x.title}"`;
    const cited = (x.source ?? []).map(n => original.get(n) ?? '');
    const said = units(cited);
    const words = 'text' in x ? x.text : [`${x.title}. ${x.instruction}`, ...(x.asides ?? []).map(a => a.text)].join(' ');
    for (const { n, text } of measured(plainSentence(words))) {
      // A number from elsewhere on the page, such as an equipment list, has no sentence to cite.
      // "{2 tablespoons} of the olive oil" may repeat the step's own row, which is checked against the ingredient list.
      if (!said.has(n) && !inCorrections.has(n) && !('ingredients' in x && units(x.ingredients).has(n)) && (anywhere.has(n) || !known.has(n))) errors.push(`${where} says ${text}, which its source sentences do not`);
    }
    const counts = numbers(cited.join(' '));
    for (const p of sentence(words)) for (const n of p.amount ? numbers(p.amount.text) : []) if (!counts.has(n)) look.push(`${where} has {${p.amount!.text}}, a number its source sentences do not have`);
    for (const p of sentence(words)) {
      const bare = p.text?.match(/\b(?:\d+|two|three|four|five|six|eight|ten|twelve) (?!(?:minutes?|hours?|seconds?|days?|weeks?|flour|inch|centim(?:eter|etre)s?|cm|mm|to|or|more|percent|months?|by|sides?|times|bowls?|and|long|inches|°F)\b)[a-z]+/i);
      if (bare) look.push(`${where}: should "${bare[0]}" scale? If so, mark it {…}`);
    }
  }
  for (const [n, sentenceText] of original) {
    // An ingredient line that says "divided" has its amount spread over several steps.
    if (/^(intro|page|live|line)\./.test(n) || !carried.has(n) || /\bdivided\b/i.test(sentenceText)) continue;
    const citing = parts.filter(x => x.source?.includes(n));
    // So is one that two steps share; the totals are compared with the source lines above.
    if (citing.length > 1 && !scraped.length && leadingAmount(sentenceText)) { look.push(`${n} "${sentenceText}" is shared by ${citing.length} steps; do their amounts add up?`); continue; }
    if (!scraped.length && leadingAmount(sentenceText)) {
      const bought = overlay.recipes.flatMap(r => r.steps.flatMap(s => s.ingredients ?? [])).flatMap(i => (isMade(i) ? [] : eachBought(i))).filter(b => names(b.item).some(x => sentenceText.toLowerCase().includes(x)));
      const same = Map.groupBy(bought, b => findFood(b.item) ?? b.item);
      if ([...same.values()].some(rows => rows.length > 1 && totalsAgree([sentenceText], rows))) continue;
    }
    const by = units(citing.map(({ source, ...x }) => x));
    for (const m of measured(stepText(sentenceText))) if (!by.has(m.n)) errors.push(`sentence ${n} says ${m.text}, but the step that cites it does not`);
  }
  for (const { b } of overlay.recipes.flatMap(r => r.steps.flatMap(s => s.ingredients ?? [])).flatMap(i => (isMade(i) ? [] : eachBought(i).map(b => ({ b }))))) {
    // "Vegetable or chicken stock" names vegetable stock, though not in one piece.
    const together = everything.split(/[.\n]|\d /).some(t => ownNames(b.item).some(n => n.includes(' ') && n.split(' ').every(w => says(t, w))));
    if (!together && !ownNames(b.item).some(n => everything.includes(n))) look.push(`is "${b.item}" what the source means? It never uses that name`);
  }
  const pageNumbers = numbers([...original.values(), ...(live?.recipes ?? []).flatMap(r => [r.yield, r.totalMinutes])].join(' ') + ' ' + scraped.flatMap(r => [r.yield, r.totalMinutes, r.totalMinutes && `${Math.floor(r.totalMinutes / 60)} ${r.totalMinutes % 60}`, ...r.lines!.map(l => l.item)]).join(' '));
  for (const c of overlay.corrections ?? []) for (const n of numbers(c.replace(/\d{4}-\d{2}-\d{2}/g, ''))) if (!pageNumbers.has(n)) look.push(`a correction says ${Number(n)}, which is nowhere in the source: "${c.slice(0, 120)}"`);
  const pointer = [...original.values()].concat(scraped.flatMap(r => r.lines!.map(l => l.item))).find(t => /\bsee (?:the )?(?:tips?|notes?)\b/i.test(t));
  if (pointer && ![...carried].some(n => n.startsWith('live.')) && !/\b(?:tip|note)s?\b/i.test([...(overlay.corrections ?? []), ...(overlay.recipes.flatMap(r => [...(r.notes ?? []), ...(r.before ?? [])]).map(n => n.text))].join(' '))) look.push(`the source points to a tip or note ("${pointer.slice(0, 90)}"); if it was not saved, say so in corrections`);
  // Paragraphs around the recipe that no step or note uses, leaving out those that only repeat the recipe itself.
  const said = new Set(scraped.flatMap(r => [...r.lines!.map(l => l.item), ...r.steps.map(s => s.instruction)]).join(' ').toLowerCase().match(/[a-z]{4,}/g) ?? []);
  for (const [n, paragraph] of original) {
    if (!/^(page|live)\.\d+$/.test(n) || carried.has(n) || overlay.recipes.some(r => r.readers?.some(f => citedNotes(f).includes(n))) || overlay.readersSkipped?.includes(n) || [...carried].some(c => c.startsWith(`${n}.`))) continue;
    // The page read again can differ from the saved copy only in its quotation marks.
    if (n.startsWith('live.') && letters([...original].filter(([k]) => k.startsWith('page.')).map(([, t]) => t).join(' ')).includes(letters(paragraph))) continue;
    const own = paragraph.toLowerCase().match(/[a-z]{4,}/g) ?? [];
    if (own.length > 5 && paragraph.split(" ").length > 14 && own.filter(w => !said.has(w)).length / own.length > 0.35) look.push(`not used: ${n} "${paragraph.slice(0, 160)}"`);
  }

  const findings = overlay.recipes.flatMap(r => (r.readers ?? []).map(f => ({ r, f })));
  // A page read live has no list of what is recipe and what is not, so show what was passed over among the sentences that were used.
  if (!scraped.length) {
    const order = [...original];
    const used = order.map(([n], i) => (carried.has(n) ? i : -1)).filter(i => i >= 0);
    for (const [n, t] of order.slice(used[0] ?? 0, (used.at(-1) ?? -1) + 1)) if (!/^(intro|page|live|line)\./.test(n) && !carried.has(n) && t.split(/\s+/).length > 4 && !findings.some(({ f }) => citedNotes(f).includes(n))) look.push(`not used: ${n} "${t.slice(0, 160)}"`);
  }

  if (!scraped.length && !buildEntry(links.find(l => l.id === id)!, 0).notes.length) {
    const after = [...original].slice([...original].findLastIndex(([n]) => carried.has(n)) + 1).filter(([, t]) => t.split(/\s+/).length > 5).map(([n]) => n);
    const cited = new Set<unknown>([...findings.flatMap(({ f }) => citedNotes(f)), ...(overlay.readersSkipped ?? [])]);
    const left = after.filter(n => !cited.has(n));
    if (left.length) look.push(`${left.length} of the ${after.length} longer lines after the recipe are not cited, the last cited being ${after.findLast(n => cited.has(n)) ?? 'none'} and the last on the page ${after.at(-1)}; were the comments read to the end?`);
  }

  // Every reader note is cited or deliberately skipped, and every change can be made and leaves a recipe the site can read.
  const comments = buildEntry(links.find(l => l.id === id)!, 0).notes;
  const count = comments.length;
  if (count || findings.length || overlay.readersSkipped) {
    const cited = new Set([...findings.flatMap(({ f }) => citedNotes(f)), ...(overlay.readersSkipped ?? [])]);
    for (const n of cited) if (typeof n === 'string' ? !original.has(n) : n < 1 || n > count) errors.push(`there is no reader note ${n}`);
    const left = Array.from({ length: count }, (_, i) => i + 1).filter(n => !cited.has(n));
    if (left.length) errors.push(`reader notes neither used nor skipped: ${left.join(', ')}`);
    for (const { r, f } of findings) {
      const where = `reader finding "${f.says.slice(0, 50)}"`;
      fields(f, 'finding', where);
      if (!citedNotes(f).length) errors.push(`${where} cites no comment`);
      const claimed = Math.max(0, ...[...digits(f.says).matchAll(/(?<!\bfor )\b(\d+) (?:(?:other|more|further) )?(?:readers|commenters)\b/gi)].map(m => Number(m[1])));
      const cites = [f.tried, f.said, f.against].flatMap(l => l ?? []).length;
      if (claimed > cites) errors.push(`${where} says ${claimed} readers but cites ${cites}`);
      for (const list of ['tried', 'said', 'against'] as const) {
        const names = (f[list] ?? []).map(c => [c].flat()[0]!).flatMap(n => (typeof n === 'number' ? comments[n - 1]?.author ?? [] : []));
        const twice = names.find((x, k) => names.indexOf(x) !== k);
        if (twice) look.push(`${where}: two of these comments are by ${twice}, so that is one person`);
      }
      if (f.change?.some(c => c.replace && [...measured(c.replace[1])].some(m => /minute|hour/.test(m.n) && !measured(c.replace![0]).some(x => x.n === m.n))) && !f.change.some(c => c.minutes || c.recipe)) look.push(`${where} changes a time in the words but not "minutes"`);
      for (const c of f.change ?? []) {
        fields(c, 'change', where);
        const does = ['recipe', 'minutes', 'addStep', 'removeStep', 'makes', 'replace', 'set', 'remove', 'add'].filter(k => k in c);
        if (does.length > 1) errors.push(`${where}: a change does one thing, but this one has ${does.join(' and ')}`);
      }
      const tool = f.change?.some(c => c.recipe?.equipment) ? undefined : f.change?.filter(c => c.replace).map(c => c.replace!).flatMap(([a, b]) => [...b.toLowerCase().matchAll(/\b(?:skillet|wok|dutch oven|sheet pan|baking sheet|blender|food processor|slow cooker|instant pot|pressure cooker|air fryer|rice cooker|stand mixer|grill)\b/g)].map(m => m[0]).filter(t => !a.toLowerCase().includes(t))).find(t => !JSON.stringify([r.equipment, r.steps]).toLowerCase().includes(t));
      if (tool) look.push(`${where} brings in a ${tool} without changing "equipment"`);
      const quoted = (n: number | string) => (typeof n === 'number' ? comments[n - 1]?.text : original.get(n)) ?? '';
      for (const n of (f.tried ?? []).flat()) if (typeof n === 'number' && !/\b(?:I|we|my|our|I['’]\w+|we['’]\w+|made|used|added|was|were|turned|came|did|didn['’]?t|subbed|substituted|swapped|doubled|cooked|baked|tried|skipped|loved|served|tasted|took|had|got|threw|went|put|cut|left|omitted|replaced|roasted|worked|needed|followed)\b/i.test(quoted(n))) look.push(`comment ${n} is counted as having tried it; does it say so, or only tell others what to do? "${quoted(n).slice(0, 120)}"`);
      // An amount in a change has to be the reader's own, or come from the row it changes.
      const spoken = citedNotes(f).map(quoted).join(' ');
      // A straight swap keeps the amount of a row in that step, and half or double is worked out from it.
      const theirs = new Set([...numbers(`${spoken} ${/\ban?\b/i.test(spoken) ? 1 : ''}`), ...numbers(JSON.stringify(r.steps.filter(x => f.change?.some(c => c.step === x.id)).map(x => x.ingredients)))]);
      const scaled = /\bhal(?:f|ve|ved)\b|1\/2|doubl|tripl|twice|times|\dx\b/i.test(`${spoken} ${f.says}`);
      for (const c of f.change ?? []) {
        for (const b of c.add && !isMade(c.add) ? eachBought(c.add) : []) {
          if (!b.qty && !b.note) errors.push(`${where} adds ${b.item} with no amount; say "amount not given" in its note`);
          for (const n of numbers(b.qty ?? '')) if (!theirs.has(n) && !scaled) look.push(`${where} adds ${b.qty} of ${b.item}, an amount its comments do not say`);
        }
        if (typeof c.set?.qty === 'string' && !scaled) for (const n of numbers(c.set.qty)) if (!theirs.has(n)) look.push(`${where} sets ${c.item} to ${c.set.qty}, an amount its comments do not say; is it worked out from what they do say?`);
      }
      const { recipe: changed, failed } = applyChanges(r, f.change ?? []);
      for (const c of failed) errors.push(`${where}: this change does not fit the recipe: ${JSON.stringify(c)}`);
      if (f.change) look.push(`${where} makes this: ${[...changed.steps.filter(x => JSON.stringify(x) !== JSON.stringify(r.steps.find(y => y.id === x.id))).map(x => `"${plainSentence(`${x.title}. ${x.instruction}`)}"${x.asides?.length ? ` (${x.asides.map(a => plainSentence(a.text)).join(' ')})` : ''} [${(x.ingredients ?? []).map(i => (isMade(i) ? i.from : plain(i))).join('; ')}]`), ...(f.change.some(c => c.recipe) ? [JSON.stringify(f.change.find(c => c.recipe)!.recipe)] : [])].join(' ')}`);
      for (const [k, x] of changed.steps.entries()) {
        for (const i of x.ingredients ?? []) if (isMade(i) && !changed.steps.slice(0, k).some(y => madeBy(y).includes(i.from))) errors.push(`${where}: after this change "${x.title}" uses "${i.from}", which no earlier step makes`);
      }
      for (const c of f.change ?? []) {
        // What a change brings into a step has to be used in its words.
        const step = changed.steps.find(x => x.id === c.step);
        const brought = step && !/\beverything\b|\ball (?:of )?the\b|\bthe (?:rest|ingredients)\b/i.test(step.instruction) ? [...(c.add && !isMade(c.add) ? eachBought(c.add).map(b => b.item) : []), ...(typeof c.set?.item === 'string' ? [c.set.item] : [])] : [];
        const words = step && [step.title, step.instruction, ...(step.asides ?? []).map(a => a.text)].join(' . ').toLowerCase();
        const unused = brought.filter(i => step!.ingredients?.some(x => !isMade(x) && eachBought(x).some(b => b.item === i)) && ![i, ...lineage(findFood(i) ?? '').map(k => FOODS[k]!.name), ...(/fish|meat/.test(FOODS[findFood(i) ?? '']?.aisle ?? '') ? ['fish', 'meat'] : FOODS[findFood(i) ?? '']?.aisle === 'spices' ? ['spice', 'seasoning'] : [])].join(' ').toLowerCase().split(' ').some(w => w.length > 2 && words!.includes(w.replace(/(?:es|s)$/, ''))));
        if (unused.length) look.push(`${where}: "${step!.title}" lists ${unused.join(' and ')} after the change, but its words never use ${unused.length > 1 ? 'them' : 'it'}`);
        const after = c.replace && changed.steps.find(x => x.id === c.step);
        if (after && !c.replace![1].includes(c.replace![0]) && c.replace![0].split(' ').length > 1 && [after.title, after.instruction, ...(after.asides ?? []).map(a => a.text)].some(t => t?.includes(c.replace![0]))) look.push(`${where}: "${c.replace![0]}" is still in "${after.title}" after the change`);
      }
      // A food that is gone should not still be named by a later step, an aside or something a step makes.
      const uses = (x: Recipe) => new Set(x.steps.flatMap(y => y.ingredients ?? []).flatMap(i => (isMade(i) ? [] : eachBought(i).map(b => b.item))));
      const kept = uses(changed);
      const keptNames = [...kept].join(' ').toLowerCase();
      for (const gone of [...uses(r)].filter(i => !kept.has(i))) {
        const word = gone.toLowerCase().replace(/s$/, '');
        if (word === 'water' || keptNames.includes(word)) continue;
        for (const y of changed.steps) if (says([y.title, y.instruction, ...(y.asides ?? []).map(z => z.text), ...madeBy(y), ...(y.ingredients ?? []).flatMap(i => (isMade(i) ? [i.from] : []))].join(' . ').toLowerCase(), word)) look.push(`${where}: after this change "${y.title}" still speaks of ${gone}`);
      }
      for (const s of changed.steps.filter((x, k) => JSON.stringify(x) !== JSON.stringify(r.steps[k]))) {
        marked(s.instruction, where);
        for (const b of (s.ingredients ?? []).flatMap(i => (isMade(i) ? [] : eachBought(i)))) {
          amountsOf(b, where);
          if (!findFood(b.item)) unknown.add(b.item);
        }
      }
    }
  }
  return { errors: [...new Set(errors)], unknownFoods: [...unknown], look: [...new Set(look)] };
}

/** Weights per cup in lines that give both, such as "1 cup/126 grams all-purpose flour", by the food's plain name. */
function savedWeights(): Map<string, number[]> {
  const both = new RegExp(`^(${AMOUNT.source})\\s*(cups?|tablespoons?|tbsp)\\s*(?:packed\\s*)?[/(]\\s*(?:about )?(\\d+(?:\\.\\d+)?)\\s*(?:grams?|g)\\)?\\s+(.+)`, 'i');
  const state = /^(?:packed|cold|warm|hot|softened|melted|room-temperature|freshly|king arthur|unbleached) /i;
  const weights = new Map<string, number[]>();
  for (const l of links) {
    for (const { item } of findRecipes(loadScraped(l.id)).flatMap(r => r.lines!)) {
      const m = item.match(both);
      if (!m) continue;
      let name = m[4]!.toLowerCase().replace(/\s*[,(;].*/, '').replace(/ or .*/, '').trim();
      while (state.test(name)) name = name.replace(state, '');
      const cups = readNumber(m[1]!.trim()) * findUnit(m[2]!)!.ml! / CUP;
      const key = findFood(name) ?? name;
      weights.set(key, [...(weights.get(key) ?? []), Math.round(Number(m[3]) / cups)].sort((a, b) => a - b));
    }
  }
  return weights;
}

const [command, ...args] = process.argv.slice(2);
if (command === 'source' && args[0]) {
  await source(args[0], args.includes('--live'), args.includes('--saved'));
} else if (command === 'check') {
  const ids = args.length ? args : readdirSync('recipes').filter(f => /^[0-9a-f]{16}\.json$/.test(f)).map(f => f.replace('.json', ''));
  let failed = 0;
  const unknown = new Map<string, string[]>();
  // Questions are only worth printing when someone is working on particular files.
  const looks: string[] = [];
  for (const id of ids) {
    const overlay = loadOverlay(id);
    const { errors, unknownFoods, look } = overlay ? check(overlay, id) : { errors: [`recipes/${id}.json does not exist`], unknownFoods: [], look: [] };
    if (args.length) looks.push(...look.map(l => `${id} ${l}`));
    for (const food of unknownFoods) unknown.set(food, [...(unknown.get(food) ?? []), id]);
    if (errors.length) { failed++; console.log(`${id} ${overlay?.title ?? overlay?.recipes?.[0]?.name ?? ''}\n  ${errors.join('\n  ')}`); }
  }
  if (looks.length) console.log(`To look at while rereading (not failures):\n  ${looks.join('\n  ')}`);
  if (catalogErrors.length) console.log(`config/foods.json\n  ${catalogErrors.join('\n  ')}`);
  if (unknown.size) console.log(`Foods to add to config/foods.json:\n  ${[...unknown].map(([food, at]) => `${food} (${at.join(', ')})`).join('\n  ')}`);
  console.log(`${ids.length - failed} of ${ids.length} recipe files pass`);
  process.exit(failed || catalogErrors.length ? 1 : 0);
} else if (command === 'add-foods' && args[0]) {
  const file = 'config/foods.json';
  const foods: Record<string, any> = JSON.parse(readFileSync(file, 'utf8'));
  const added: Record<string, any> = JSON.parse(readFileSync(args[0], 'utf8'));
  for (const [key, food] of Object.entries(added)) {
    const known = foods[key] ??= {};
    for (const [k, v] of Object.entries<any>(food)) {
      // What is there stays, and stays first: the first weight is the one used when a recipe names no size.
      if (Array.isArray(known[k])) known[k] = [...new Set([...known[k], ...v])];
      else if (typeof known[k] === 'object' && typeof v === 'object') known[k] = { ...known[k], ...Object.fromEntries(Object.entries(v).filter(([x]) => !(x in known[k]))) };
      else known[k] ??= v;
    }
    // The plain name has to list each of its forms.
    const plainFood = foods[foods[key].of];
    if (foods[key].form && plainFood?.choose && !plainFood.choose.includes(key)) plainFood.choose.push(key);
  }
  const before = catalogErrors.length;
  for (const key of Object.keys(FOODS)) delete FOODS[key];
  resetFoods();
  loadFoods(foods);
  if (catalogErrors.length > before) {
    console.log(`Nothing was written:\n  ${catalogErrors.slice(before).join('\n  ')}`);
    process.exit(1);
  }
  const oneLine = (v: any): string => Array.isArray(v) ? `[${v.map(oneLine).join(', ')}]` : v && typeof v === 'object' ? `{${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${oneLine(x)}`).join(', ')}}` : JSON.stringify(v);
  writeFileSync(file, `{\n${Object.keys(foods).sort().map(k => `  ${JSON.stringify(k)}: ${oneLine(foods[k])}`).join(',\n')}\n}\n`);
  console.log(`${Object.keys(added).length} foods added or filled in, ${Object.keys(foods).length} in all`);
} else if (command === 'compared' && args.length) {
  const failing = args.filter(id => { const overlay = loadOverlay(id); return !overlay || check(overlay, id).errors.length; });
  if (failing.length) {
    console.log(`Nothing was recorded, because these do not pass check: ${failing.join(' ')}`);
    process.exit(1);
  }
  const before: string[] = JSON.parse(readFileSync('recipes/reread.json', 'utf8'));
  writeFileSync('recipes/reread.json', JSON.stringify([...new Set([...before, ...args])]).replace(/,/g, ', ') + '\n');
  console.log(`${args.length} recorded as compared by a second agent`);
} else if (command === 'findings') {
  for (const id of args.filter(a => !a.startsWith('--'))) {
    const overlay = loadOverlay(id);
    const comments = buildEntry(links.find(l => l.id === id)!, 0).notes;
    const original = sourceSentences(id, savedRecipes(id));
    // On a page read live, the whole paragraph is shown for the line cited, since the rest of the comment often qualifies it.
    const comment = (n: number | string) => (typeof n === 'number' ? `${n} ${comments[n - 1]?.author ?? ''}: ${comments[n - 1]?.text}` : `${n}: ${[...original].filter(([k]) => (/^\d/.test(n) ? k.split('.')[0] === n.split('.')[0] : k === n)).map(([, t]) => t).join(' ')}`);
    if (args.includes('--by-comment')) {
      // The other way round, to see what in a comment made it into no finding.
      const using = new Map<string, string[]>();
      for (const f of (overlay?.recipes ?? []).flatMap(r => r.readers ?? [])) {
        for (const c of (['tried', 'said', 'against'] as const).flatMap(l => f[l] ?? [])) {
          const k = [c].flat().map(comment).join(' … ');
          using.set(k, [...(using.get(k) ?? []), f.says]);
        }
      }
      for (const [k, says] of [...using].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))) console.log(`\n${k}\n${says.map(x => `   -> ${x}`).join('\n')}`);
      continue;
    }
    for (const f of (overlay?.recipes ?? []).flatMap(r => r.readers ?? [])) {
      console.log(`\n## ${f.says}`);
      if (f.change) console.log(`   change: ${JSON.stringify(f.change)}`);
      for (const list of ['tried', 'said', 'against'] as const) for (const c of f[list] ?? []) console.log(`   ${list} ${[c].flat().map(comment).join(' … ')}`);
    }
    if (overlay?.readersSkipped?.length) console.log(`\n## Skipped\n${overlay.readersSkipped.map(n => `   ${comment(n)}`).join('\n')}`);
  }
} else if (command === 'foods') {
  const lines = new Map<string, number>();
  for (const l of links) for (const { item } of findRecipes(loadScraped(l.id)).flatMap(r => r.lines!)) lines.set(item, (lines.get(item) ?? 0) + 1);
  let named = 0;
  for (const [line, times] of [...lines].sort((a, b) => a[0].localeCompare(b[0]))) {
    const foods = foodsIn(line);
    if (foods.length) named += times;
    if (!foods.length || args.includes('--all')) console.log(`${line}${foods.length ? `  [${foods.join(', ')}]` : ''}`);
  }
  const all = [...lines.values()].reduce((a, b) => a + b, 0);
  console.log(`${named} of ${all} saved ingredient lines name a food in the catalog (${Object.keys(FOODS).length} foods)`);
} else if (command === 'weights') {
  let total = 0;
  const missing = new Map<string, Set<string>>();
  for (const file of readdirSync('recipes').filter(f => /^[0-9a-f]{16}\.json$/.test(f))) {
    for (const i of (loadOverlay(file.replace('.json', ''))!.recipes ?? []).flatMap(r => r.steps).flatMap(s => s.ingredients ?? [])) {
      for (const b of isMade(i) ? [] : eachBought(i)) {
        if (!b.qty) continue;
        total++;
        if (!grams(b)) missing.set(findFood(b.item) ?? b.item, (missing.get(findFood(b.item) ?? b.item) ?? new Set()).add(b.qty));
      }
    }
  }
  const lost = [...missing.values()].reduce((n, s) => n + s.size, 0);
  if (missing.size) console.log(`Cannot be turned into grams:\n  ${[...missing].map(([food, amounts]) => `${food}: ${[...amounts].join('; ')}`).join('\n  ')}`);
  console.log(`${total - lost} of ${total} amounts can be turned into grams`);
  // A wide gap means a wrong entry in the table, a wrong line in a recipe, or a source that rounds a cup to 8 ounces.
  for (const [food, cups] of savedWeights()) {
    const table = FOODS[food] && grams({ qty: '1 cup', item: FOODS[food]!.name });
    const saved = cups[Math.floor(cups.length / 2)]!;
    if (table && Math.abs(saved - table.low) / table.low > 0.1) console.log(`${food}: the table says ${Math.round(table.low)} g a cup, ${cups.length} saved recipes say ${saved}`);
  }
} else if (command === 'progress') {
  const held: Record<string, string> = existsSync('recipes/held.json') ? JSON.parse(readFileSync('recipes/held.json', 'utf8')) : {};
  const ids = [...new Set(links.map(l => l.id))];
  const done = ids.filter(id => existsSync(`recipes/${id}.json`));
  const reread: string[] = existsSync('recipes/reread.json') ? JSON.parse(readFileSync('recipes/reread.json', 'utf8')) : [];
  const unread = done.filter(id => !reread.includes(id));
  const both = done.filter(id => held[id]);
  const left = ids.filter(id => !done.includes(id) && !held[id]);
  if (args.includes('--left')) for (const id of left) { const e = buildEntry(links.find(l => l.id === id)!, 0); console.log([id, e.source, e.title, `${e.scraped.reduce((n, r) => n + r.lines!.length, 0)} ingredients`, `${e.scraped.reduce((n, r) => n + r.steps.length, 0)} steps`, `${e.notes.length} comments`, e.tags.join(' ')].join(' | ')); }
  console.log(`${done.length - unread.length} finished, ${unread.length} written but not compared by a second agent, ${Object.keys(held).length} held, ${left.length} to do, ${ids.length} links in all`);
  if (args.includes('--unread')) console.log(unread.join(' '));
  for (const id of both) console.log(`${id} is both finished and held`);
  // The phone app, or a later scrape, may have got a page that could not be read before.
  for (const id of Object.keys(held)) if (ids.includes(id) && !done.includes(id) && savedRecipes(id).length) console.log(`${id} is held, but its recipe has been saved since: "${held[id]}"`);
  for (const id of Object.keys(held)) if (!ids.includes(id)) console.log(`held.json has ${id}, which is not a link`);
} else if (command === 'misfits') {
  let count = 0;
  for (const file of readdirSync('recipes').filter(f => /^[0-9a-f]{16}\.json$/.test(f))) {
    const overlay = loadOverlay(file.replace('.json', ''))!;
    if (!overlay.misfits?.length) continue;
    count += overlay.misfits.length;
    console.log(`${overlay.title ?? overlay.recipes?.[0]?.name} (${overlay.id})`);
    for (const m of overlay.misfits) console.log(`  "${m.source}"\n    Problem: ${m.problem}\n    Did: ${m.did}`);
  }
  console.log(`${count} misfits`);
} else if (command === 'todo') {
  const rows = links.map(l => ({ l, entry: buildEntry(l, 0), found: problems(l.id), done: existsSync(`recipes/${l.id}.json`) }));
  const open = rows.filter(r => !r.done);
  for (const r of open.filter(r => r.found.length)) console.log(`${r.l.id}  ${r.entry.title} (${r.entry.source}): ${r.found.join('; ')}`);
  console.log(`\n${rows.length - open.length} links have a recipe file. ${open.filter(r => r.found.length).length} of the other ${open.length} have missing or odd data.`);
  if (args.includes('--all')) console.log(open.filter(r => !r.found.length).map(r => `${r.l.id}  ${r.entry.title}`).join('\n'));
} else {
  console.log('Usage: bun run recipes todo | source <id> [--live] | check [id...] | findings <id> [--by-comment] | add-foods <file> | compared <id...> | progress [--left] [--unread] | misfits | foods | weights');
}
