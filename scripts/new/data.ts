import { createHash } from 'crypto';
import { existsSync, readFileSync } from 'fs';
import { parseLinksMarkdown, type ParsedLink } from '../parseLinks.ts';
import type { Note, Recipe, Step } from './model.ts';
import './catalog.ts';

export * from './model.ts';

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
  /** What a cook would be missing, when the saved page lost part of the recipe. Shown first on the page. */
  incomplete?: string;
  /** The id of another saved link that has the whole recipe, when this one is incomplete. */
  full?: string;
  /** What this format could not say cleanly, collected by `recipes misfits` to improve it. Not published. */
  misfits?: Misfit[];
  /** Numbers of the reader notes that hold nothing a cook would want to know. */
  readersSkipped?: Array<number | string>;
  recipes?: Recipe[];
}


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
  incomplete?: string;
  full?: string;
  /** Why there is no recipe for this link, from recipes/held.json. */
  held?: string;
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
  // Epicurious writes "20 min" and "1 hour".
  const plain = typeof value === 'string' && value.match(/^(\d+) (min|hour)/);
  if (plain) return Number(plain[1]) * (plain[2] === 'hour' ? 60 : 1);
  const m = typeof value === 'string' && value.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?)?$/);
  if (!m) return undefined;
  const total = Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) + Number(m[4] ?? 0) / 60;
  return total >= 1 ? Math.round(total) : undefined;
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
  if (!existsSync(file)) return undefined;
  const live: LivePage = JSON.parse(readFileSync(file, 'utf8'));
  return { ...live, text: live.text.replace(/&(?:ordm|deg);/g, '°').replace(/&nbsp;/g, ' ').replace(/&frac12;/g, '½').replace(/&frac14;/g, '¼').replace(/&frac34;/g, '¾').replace(/&(?:rsquo|#8217);/g, '’').replace(/&amp;/g, '&') };
}
export function sourceSentences(id: string, scraped: Recipe[]): Map<string, string> {
  const live = scraped.length ? undefined : loadLive(id);
  // Recipe data that lists ingredients but no steps is no use to cite, so the page's own lines are numbered instead.
  const steps = sentences(scraped.length ? scraped : live?.recipes.some(r => r.steps.length) ? live.recipes : [], live?.text);
  // The page's introduction often holds advice too: "intro.2". A step may use it but does not have to.
  let intro = '';
  walk(loadScraped(id)?.json_ld_objects, o => { if (!intro && isType(o, 'Recipe')) intro = plainText(o.description); });
  const first = sentences([{ name: '', steps: [{ instruction: intro }] }]);
  // Recipe files cite these numbers, so how paragraphs are chosen and counted must not change.
  // Tips, questions and storage advice around a recipe card: "page.12" is the twelfth paragraph saved from the page.
  const saved = loadScraped(id);
  const page = scraped.length && saved?.main_html_content ? readableText(saved.main_html_content).filter(t => t.length > 20).slice(0, 250) : [];
  // The scraper kept only the first 50,000 characters of a page. When the page has been read again, "live.N" is what it has beyond that.
  const fromData = live?.recipes.some(r => r.steps.length) ? live.recipes : [];
  const had = [...page, ...fromData.flatMap(r => [...r.steps.map(s => s.instruction), ...(r.lines ?? []).map(l => l.item)])].join('\n').toLowerCase();
  const fresh = scraped.length || fromData.length ? [...new Set((loadLive(id)?.text ?? '').split('\n').map(t => t.trim()))].filter(t => !had.includes(t.toLowerCase())) : [];
  // Short lines, such as "Hi Kamini – uncovered throughout.", are counted after the long ones.
  const again = [...fresh.filter(t => t.length > 40).slice(0, 250), ...fresh.filter(t => t.length <= 40 && t.split(/\s+/).length > 3).slice(0, 250)];
  // A whole paragraph, or one sentence of it: "page.12" and "page.12.2".
  const numbered = (paragraphs: string[], kind: string) => paragraphs.flatMap((t, k) => {
    const parts = [...sentences([{ name: '', steps: [{ instruction: t }] }]).values()];
    return [[`${kind}.${k + 1}`, t] as const, ...(parts.length > 1 ? parts.map((p, m) => [`${kind}.${k + 1}.${m + 1}`, p] as const) : [])];
  });
  return new Map([...steps, ...[...first].map(([n, s]) => [n.replace(/^1\./, 'intro.'), s] as const), ...numbered(page, 'page'), ...numbered(again, 'live'), ...scraped.flatMap(r => r.lines!).map((l, k) => [`line.${k + 1}`, l.item] as const)]);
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

/**
 * The recipes the scraper saved, as far as a recipe file knows of them. A file written when there were none cites the lines
 * of the page as it was read, and still does if the scraper gets the page later.
 */
export function savedRecipes(id: string): Recipe[] {
  const recipes = findRecipes(loadScraped(id));
  return recipes.length && loadOverlay(id)?.sourceHash === hashRecipes([]) ? [] : recipes;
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

const HELD: Record<string, string> = existsSync('recipes/held.json') ? JSON.parse(readFileSync('recipes/held.json', 'utf8')) : {};

export function buildEntry(link: ParsedLink, linksLine: number): Entry {
  const data = loadScraped(link.id);
  const saved = data?.scraping_status === 'scraped';
  const overlay = loadOverlay(link.id);
  const scraped = saved ? savedRecipes(link.id) : [];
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
    incomplete: overlay?.incomplete,
    full: overlay?.full,
    held: HELD[link.id],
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
