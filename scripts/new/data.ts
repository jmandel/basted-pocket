import { createHash } from 'crypto';
import { existsSync, readFileSync } from 'fs';
import { parseLinksMarkdown, type ParsedLink } from '../parseLinks.ts';
import { findFood } from './foods.ts';
import { addAmounts } from './amount.ts';

/** An ingredient of a scraped recipe is one line of text. */
export interface Line { item: string }

/** One food and how much of it. */
export interface Bought {
  qty?: string;
  /** The same amount said another way by the source: a weight, a volume or a count. */
  also?: string | string[];
  /** Does not change with the servings, such as oil that fills the pot halfway. */
  fixed?: boolean;
  item: string;
  note?: string;
  optional?: boolean;
}
/** Either/or. Every option is complete and none is the main one; a list is a set used together. */
export interface Choice {
  or: Array<Bought | Bought[]>;
  also?: string | string[];
  note?: string;
  optional?: boolean;
}
/** Something an earlier step made, by name. `qty` is set when only part of it is used. */
export interface Made { from: string; qty?: string; also?: string | string[]; note?: string }
export type StepIngredient = Bought | Choice | Made;
export const isMade = (i: StepIngredient): i is Made => 'from' in i;
export const isChoice = (i: StepIngredient): i is Choice => 'or' in i;
/** The rows of a choice, or the row itself. */
export const eachBought = (i: Bought | Choice): Bought[] => (isChoice(i) ? i.or.flat() : [i]);

export interface Step {
  id?: string;
  part?: string;
  title?: string;
  instruction: string;
  /** Id of an earlier, unattended step this one happens alongside. */
  during?: string;
  /** Times the source states, using the low end of a range: hands-on and waiting. */
  minutes?: { active?: number; wait?: number };
  ingredients?: StepIngredient[];
  makes?: string | string[];
  /** The source sentences this step carries, as numbered by `recipes source`: "3.2" is the second sentence of step 3. */
  source?: string[];
}
/** Storage, make-ahead and general advice, with the sentences it comes from. */
export interface Advice { text: string; source?: string[] }
export const madeBy = (s: Step): string[] => [s.makes ?? []].flat();

export interface Recipe {
  name: string;
  yield?: string;
  totalMinutes?: number;
  /** Scraped recipes only. In a recipe file each step has its own, and shoppingList() adds them up. */
  lines?: Line[];
  steps: Step[];
  notes?: Advice[];
}

/** One entry in the list at the top of a recipe: the same food from several steps is added together. */
export type Needed = (Bought | Choice) & { part?: string };

const foodKey = (b: Bought) => findFood(b.item) ?? b.item.toLowerCase();
const rowKey = (i: Bought | Choice) => (isChoice(i) ? i.or.map(o => [o].flat().map(foodKey).join('+')).join('|') : foodKey(i)) + (i.optional ? '?' : '');

/** Second amounts add up only when both have them in the same units. */
function addAlso(a?: string | string[], b?: string | string[]): string[] | undefined {
  const [x, y] = [[a ?? []].flat(), [b ?? []].flat()];
  const sums = x.map((s, n) => addAmounts(s, y[n])!);
  return x.length && x.length === y.length && !sums.some(s => s.includes('+')) ? sums : undefined;
}

function addBought(a: Bought, b: Bought): Bought {
  if (a.qty && !b.qty) return { ...a, note: [a.note, `plus more ${(b.note ?? '').replace(/^(plus )?more\b\s*/, '')}`.trim()].filter(Boolean).join(', ') };
  if (b.qty && !a.qty) return addBought(b, a);
  return {
    ...a,
    qty: addAmounts(a.qty, b.qty),
    also: addAlso(a.also, b.also),
    note: [...new Set([a.note, b.note].filter(Boolean))].join('; ') || undefined,
  };
}

export function shoppingList(recipe: Recipe): Needed[] {
  const list: Needed[] = [];
  for (const step of recipe.steps) {
    for (const i of step.ingredients ?? []) {
      if (isMade(i)) continue;
      const at = list.findIndex(n => n.part === step.part && rowKey(n) === rowKey(i));
      const same = list[at];
      if (!same) list.push({ ...i, part: step.part });
      else if (isChoice(same) && isChoice(i)) {
        list[at] = { ...same, or: same.or.map((o, n) => (Array.isArray(o) ? o.map((x, k) => addBought(x, (i.or[n] as Bought[])[k]!)) : addBought(o, i.or[n] as Bought))) };
      } else if (!isChoice(same) && !isChoice(i)) list[at] = { ...addBought(same, i), part: step.part };
    }
  }
  return list;
}

export interface Misfit { source: string; problem: string; did: string }

/** A checked-in file, recipes/<link id>.json, laid over the scraped data. */
export interface Overlay {
  id: string;
  /** Hash of the scraped wording this was written from; `check` reports it when the source changes. */
  sourceHash?: string;
  /** Set when the content was read from the live page: the site and the date. */
  basis?: string;
  title?: string;
  description?: string;
  totalMinutes?: number;
  yield?: string;
  /** What was wrong in the scraped data or the source, in plain words. */
  corrections?: string[];
  /** What this format could not say cleanly, collected by `recipes misfits` to improve it. Not published. */
  misfits?: Misfit[];
  recipes?: Recipe[];
}

export interface Note { author?: string; text: string }

export interface Entry {
  id: string;
  url: string;
  title: string;
  description: string;
  source: string;
  author?: string;
  tags: string[];
  added?: string;
  image?: string;
  saved: boolean;
  totalMinutes?: number;
  yield?: string;
  /** Best available recipes: the overlay's when it has them, otherwise the scraped ones. */
  recipes: Recipe[];
  /** The scraped recipes, kept so an overlay page can still show the original wording. */
  scraped: Recipe[];
  structured: boolean;
  /** The source's sentences by number, for steps that point at them. */
  original: Map<string, string>;
  corrections: string[];
  basis?: string;
  notes: Note[];
  video?: string;
  text: string[];
  linksLine: number;
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', frac12: '½', frac14: '¼', frac34: '¾',
  deg: '°', eacute: 'é', egrave: 'è', ntilde: 'ñ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“',
  ndash: '–', mdash: '—', hellip: '…', times: '×',
};

export function plainText(value: unknown): string {
  let s = String(value ?? '');
  // Some sites escape twice, so decode until nothing changes.
  for (let i = 0; i < 3; i++) {
    const next = s
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
      .replace(/&([a-z]+\d*);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
    if (next === s) break;
    s = next;
  }
  return s.replace(/<br\s*\/?>/gi, ' ').replace(/<\/?[a-z][^>]*>/gi, '').replace(/\s+/g, ' ').trim();
}

export function parseMinutes(value: unknown): number | undefined {
  const m = typeof value === 'string' && value.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?)?$/);
  if (!m) return undefined;
  const total = Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) + Number(m[4] ?? 0) / 60;
  return total >= 1 ? Math.round(total) : undefined;
}

export function formatMinutes(total: number): string {
  if (total < 60) return `${total} min`;
  if (total >= 2880) return `${Math.round(total / 1440)} days`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

function cleanIngredient(line: string): string {
  return plainText(line)
    .replace(/(\d)\.0(?=\D|$)/g, '$1')
    .replace(/\(\s*,\s*/g, '(')
    .replace(/\s+([,;)])/g, '$1');
}

function cleanYield(value: unknown): string | undefined {
  const options = [value].flat().map(v => plainText(v)).filter(Boolean);
  const best = options.find(o => /[a-z]/i.test(o) && !/^\d+ items?$/i.test(o)) ?? options[0];
  if (!best) return undefined;
  const s = best.replace(/(\d)\.0/g, '$1').replace(/^(serves|makes)\s+/i, (_, w) => w[0].toUpperCase() + w.slice(1).toLowerCase() + ' ');
  if (/^\d+$/.test(s)) return `Serves ${s}`;
  return s.replace(/^(\d+(?:\s*(?:to|-|–)\s*\d+)?) (servings|people)$/i, 'Serves $1');
}

function walk(node: any, visit: (o: any) => void): void {
  if (Array.isArray(node)) node.forEach(n => walk(n, visit));
  else if (node && typeof node === 'object') {
    visit(node);
    Object.values(node).forEach(n => walk(n, visit));
  }
}

const isType = (o: any, type: string) => [o?.['@type']].flat().includes(type);

function readSteps(node: any, part?: string): Step[] {
  if (!node) return [];
  if (Array.isArray(node)) return node.flatMap(n => readSteps(n, part));
  if (typeof node === 'string') {
    return node.split(/\n+/).map(plainText).filter(Boolean).map(instruction => ({ instruction, part }));
  }
  if (isType(node, 'HowToSection')) return readSteps(node.itemListElement, plainText(node.name).replace(/:$/, '') || part);
  const instruction = plainText(node.text || node.name);
  return instruction ? [{ instruction, part }] : [];
}

export function readRecipe(raw: any): Recipe {
  const ingredients = [raw.recipeIngredient ?? []].flat().map(cleanIngredient).filter(Boolean);
  const prep = parseMinutes(raw.prepTime) ?? 0;
  const cook = parseMinutes(raw.cookTime) ?? 0;
  return {
    name: cleanTitle(plainText(raw.name)),
    yield: cleanYield(raw.recipeYield),
    totalMinutes: parseMinutes(raw.totalTime) ?? (prep + cook || undefined),
    lines: ingredients.map(item => ({ item })),
    steps: readSteps(raw.recipeInstructions),
  };
}

const SOURCES: Record<string, string> = {
  'cooking.nytimes.com': 'NYT Cooking', 'nytimes.com': 'The New York Times', 'maangchi.com': 'Maangchi',
  'theguardian.com': 'The Guardian', 'seriouseats.com': 'Serious Eats', 'epicurious.com': 'Epicurious',
  'kingarthurbaking.com': 'King Arthur Baking', 'food52.com': 'Food52', 'smittenkitchen.com': 'Smitten Kitchen',
  'bonappetit.com': 'Bon Appétit', '101cookbooks.com': '101 Cookbooks', 'joyva.com': 'Joyva',
  'thewoksoflife.com': 'The Woks of Life', 'ottolenghi.co.uk': 'Ottolenghi', 'youtube.com': 'YouTube',
  'americastestkitchen.com': 'America’s Test Kitchen', 'thekitchn.com': 'The Kitchn', 'pbs.org': 'PBS',
  'washingtonpost.com': 'The Washington Post', 'siftandsimmer.com': 'Sift & Simmer',
  'cooking-therapy.com': 'Cooking Therapy', 'olivemagazine.com': 'Olive', 'independent.co.uk': 'The Independent',
};

function sourceName(url: string): string {
  const original = url.match(/web\.archive\.org\/web\/\d+\/(.+)/)?.[1] ?? url;
  const host = new URL(original).hostname.replace(/^www\./, '');
  return SOURCES[host] ?? host;
}

export function cleanTitle(title: string): string {
  return title
    .split(/\s+\|\s+/)[0]!
    .replace(/\s+[-–—]\s+(NYT Cooking|Maangchi(\.com)?|Joyva|YouTube|The Woks of Life|101 Cookbooks|Cooking Therapy|The New York Times|The Washington Post|Wishbone Kitchen|So Many Miles|RecipeTin \w+|Swasthi.s Recipes|A Cozy Kitchen|smitten kitchen|Patagonia Provisions)$/i, '')
    .replace(/\s+recipe by Maangchi$/i, '')
    .replace(/\s+recipe\s+[-–—]\s+Ma\w*(\.c\w*)?$/i, '')
    .replace(/\*/g, '')
    .replace(/\s+recipe$/i, '')
    .trim();
}

function titleFromUrl(url: string): string {
  const slug = new URL(url).pathname.split('/').filter(Boolean).pop() ?? url;
  const words = decodeURIComponent(slug).replace(/\.\w+$/, '').replace(/^\d+-/, '').split('-');
  const small = new Set(['and', 'with', 'of', 'the', 'in', 'on', 'a', 'to', 'for']);
  return words.map((w, i) => (i && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
}

/** Readable paragraphs from saved HTML, for pages that carry no recipe data. */
export function readableText(html: string): string[] {
  const body = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|nav|header|footer|aside|form|svg|noscript|button|figure|iframe)\b[\s\S]*?<\/\1>/gi, ' ')
    // Saved pages are cut at a fixed length, which can leave a script without its closing tag.
    .replace(/<(script|style|svg)\b[\s\S]*$/i, ' ')
    .replace(/<!doctype[^>]*>/gi, ' ');
  return body
    .split(/<\/?(?:p|li|h[1-6]|div|ul|ol|section|article|table|tr|td|blockquote|br)\b[^>]*>/i)
    .map(plainText)
    .filter(t => !/^(\d+ (months?|years?) ago:|previously$|video$|related$|print$|share this|click to |post navigation|(previous|next) post)/i.test(t))
    .filter(t => t.length > 2 && /[a-z]/i.test(t) && !/^(class|href|id|rel|data-[\w-]+)=|^https?:\S+$|^(skip )?advertisement$|[{};]\s*["}\w.]+\s*[:{(]/i.test(t));
}

export function findRecipes(scraped: any): Recipe[] {
  const byName = new Map<string, Recipe>();
  walk(scraped?.json_ld_objects, o => {
    if (!isType(o, 'Recipe')) return;
    const recipe = readRecipe(o);
    const size = recipe.lines!.length + recipe.steps.length;
    const seen = byName.get(recipe.name);
    if (size && (!seen || size > seen.lines!.length + seen.steps.length)) byName.set(recipe.name, recipe);
  });
  return [...byName.values()];
}

/**
 * The source's own sentences by number, so a step can point at its wording instead of repeating it.
 * Steps are counted through all the recipes on a page; a page without recipe data is counted by line.
 */
export function sentences(recipes: Recipe[], liveText = ''): Map<string, string> {
  const blocks = recipes.length ? recipes.flatMap(r => r.steps.map(s => s.instruction)) : liveText.split('\n');
  return new Map(blocks.flatMap((block, n) => block.split(/(?<=[.!?][)”"’]?)\s+(?=[(“"‘]?[A-Z0-9¼½¾⅓⅔])/).filter(Boolean).map((s, k) => [`${n + 1}.${k + 1}`, s] as const)));
}

export interface LivePage { url: string; readOn: string; recipes: Recipe[]; text: string }
/** The page as `recipes source --live` last read it. */
export function loadLive(id: string): LivePage | undefined {
  const file = `recipes/sources/${id}.json`;
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
}
export function sourceSentences(id: string, scraped: Recipe[]): Map<string, string> {
  const live = scraped.length ? undefined : loadLive(id);
  const steps = sentences(scraped.length ? scraped : live?.recipes ?? [], live?.text);
  // The page's introduction often holds advice too: "intro.2". A step may use it but does not have to.
  let intro = '';
  walk(loadScraped(id)?.json_ld_objects, o => { if (!intro && isType(o, 'Recipe')) intro = plainText(o.description); });
  const first = sentences([{ name: '', steps: [{ instruction: intro }] }]);
  return new Map([...steps, ...[...first].map(([n, s]) => [n.replace(/^1\./, 'intro.'), s] as const)]);
}

export const hashRecipes = (recipes: Recipe[]) =>
  createHash('sha256')
    .update(JSON.stringify(recipes.map(r => [r.name, r.lines?.map(l => l.item), r.steps.map(s => s.instruction)])))
    .digest('hex').slice(0, 12);

export function loadScraped(id: string): any | undefined {
  const file = `archive/${id}/data.json`;
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
}

export function loadOverlay(id: string): Overlay | undefined {
  const file = `recipes/${id}.json`;
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
}

function readNotes(scraped: any): Note[] {
  const notes = new Map<string, Note>();
  walk(scraped?.json_ld_objects, o => {
    if (!isType(o, 'Review') && !isType(o, 'Comment')) return;
    const text = plainText(o.reviewBody ?? o.text);
    if (text.length > 20) notes.set(text, { author: plainText(o.author?.name) || undefined, text });
  });
  return [...notes.values()];
}

export function buildEntry(link: ParsedLink, linksLine: number): Entry {
  const data = loadScraped(link.id);
  const saved = data?.scraping_status === 'scraped';
  const overlay = loadOverlay(link.id);
  const scraped = saved ? findRecipes(data) : [];
  const recipes = overlay?.recipes ?? scraped;

  let raw: any;
  let video: string | undefined;
  walk(data?.json_ld_objects, o => {
    if (!raw && isType(o, 'Recipe')) raw = o;
    if (!video && isType(o, 'VideoObject')) {
      const url = [o.url, o.embedUrl, o.contentUrl].find(u => /^https?:/.test(u ?? ''));
      video = url?.replace(/youtube\.com\/embed\/([\w-]+).*/, 'youtube.com/watch?v=$1');
    }
  });

  // Older saves recorded the photo under a directory that has since been renamed to archive/.
  const image = data?.local_image_path && `archive/${link.id}/${data.local_image_path.split('/').pop()}`;

  const isUrl = (s?: string) => !s || /^https?:/.test(s);
  // Titles imported from Pocket were cut off at 75 characters.
  const userTitle = (link.user_title?.length ?? 0) >= 74 && !isUrl(data?.fetched_title) ? undefined : link.user_title;
  const pageTitle = [userTitle, data?.fetched_title].map(t => plainText(t)).find(t => !isUrl(t));
  const title = overlay?.title
    ?? (recipes.length === 1 && recipes[0]!.name ? recipes[0]!.name : undefined)
    ?? (cleanTitle(pageTitle ?? '') || titleFromUrl(link.original_url));

  const author = plainText([raw?.author].flat().map((a: any) => a?.name ?? (typeof a === 'string' ? a : '')).filter(Boolean).join(', '));
  const one = recipes.length === 1 ? recipes[0] : undefined;
  const text = saved && !recipes.length ? readableText(data.main_html_content ?? '') : [];

  return {
    id: link.id,
    url: data?.archived_url ?? link.original_url,
    title,
    description: overlay?.description
      ?? (plainText(raw?.description) || (text.find(t => t.length > 80) ?? plainText(data?.main_text_content)).slice(0, 220)),
    source: sourceName(link.original_url),
    author: author && !/^https?:|^www\./.test(author) ? author : undefined,
    tags: [...new Set(link.user_tags)],
    added: link.user_notes?.match(/(\d{4}-\d{2}-\d{2})/)?.[1],
    image: image && existsSync(image) ? image : undefined,
    saved: saved || !!overlay?.recipes,
    totalMinutes: overlay?.totalMinutes ?? one?.totalMinutes,
    yield: overlay?.yield ?? one?.yield,
    recipes,
    scraped,
    structured: !!overlay?.recipes,
    original: overlay?.recipes ? sourceSentences(link.id, scraped) : new Map(),
    corrections: overlay?.corrections ?? [],
    basis: overlay?.basis,
    notes: readNotes(data),
    video,
    text: text.join('').length > 400 ? text : [],
    linksLine,
  };
}

export function loadEntries(): Entry[] {
  const lines = readFileSync('links.md', 'utf8').split('\n');
  // A link listed twice is one recipe with the tags from both lines.
  const links = new Map<string, ParsedLink>();
  for (const link of parseLinksMarkdown()) {
    const first = links.get(link.id);
    if (first) first.user_tags.push(...link.user_tags);
    else links.set(link.id, link);
  }
  return [...links.values()].map(link => buildEntry(link, lines.findIndex(l => l.includes(link.original_url)) + 1));
}
