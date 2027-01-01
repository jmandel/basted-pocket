#!/usr/bin/env bun
/** Builds the site into dist. The old one is in dist/old, see generateOldSite.ts. */
import { createHash } from 'crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import sharp from 'sharp';
import type { PageData } from './site/app/client.tsx';
import { byAisle } from './site/app/Ingredients.tsx';
import type { RecipeData } from './site/app/Recipe.tsx';
import type { Card, FoodRow } from './site/app/search.ts';
import { draw } from './site/app/server.tsx';
import { countPeople, eachBought, loadEntries, shoppingList, type Entry, type Finding, type Note, type Recipe } from './site/data.ts';
import { writeExplore } from './site/explore/build.ts';
import { writeExports } from './site/export.ts';
import { findFood, FOODS, foodsIn, lineage } from './site/foods.ts';
import { view } from './site/lines.ts';
import { keepOldAddresses } from './site/moved.ts';
import { learnTags } from './site/tagModel.ts';

const OUT = 'dist';
const REPO = 'https://github.com/jmandel/basted-pocket';
const FONT = 'atkinson-hyperlegible-next-latin-wght-normal.woff2';

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Files in assets/ carry a hash of their content, so browsers can keep them for good. */
function asset(name: string, content: string | Uint8Array): string {
  const [stem, ext] = name.split(/\.(?=[^.]+$)/);
  const path = `assets/${stem}.${createHash('sha256').update(content).digest('hex').slice(0, 8)}.${ext}`;
  writeFileSync(`${OUT}/${path}`, content);
  return path;
}

interface Assets { css: string; font: string; client: string; library: string; lines: string }

/** Styles are part of each page, so text can be drawn as soon as the page itself has arrived. */
function page(a: Assets, o: { title: string; className: string; head?: string; data: PageData }): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(o.title)}</title>
<style>${a.css}</style>
<link rel="modulepreload" href="${a.client}" fetchpriority="high">
<script>/2g|3g/.test(navigator.connection?.effectiveType)||document.head.append(Object.assign(document.createElement('link'),{rel:'preload',as:'font',type:'font/woff2',crossOrigin:'',href:'${a.font}'}))</script>
${o.head ?? ''}<script>try{localStorage.getItem('old-site-note')&&document.documentElement.classList.add('noted')}catch{}</script>
<script type="speculationrules">{"prefetch":[{"where":{"selector_matches":".card h2 a, .top a"},"eagerness":"moderate"}]}</script>
</head>
<body class="${o.className}">
<div id="app" data-library="${a.library}" data-lines="${a.lines}">${draw(o.data)}</div>
<script type="application/json" id="data">${JSON.stringify(o.data).replace(/</g, '\\u003c')}</script>
<script type="module" src="${a.client}"></script>
</body>
</html>
`;
}

/** Ingredient lines for search. Broader and other names are added, so "chile" finds cayenne and "green onion" finds scallions. */
function searchLines(r: Recipe): Array<string | [string, string]> {
  if (r.lines) return r.lines.map(l => l.item);
  return shoppingList(r).map(i => {
    const v = view(i);
    const keys = eachBought(i).flatMap(b => lineage(findFood(b.item) ?? ''));
    const other = [...new Set([...eachBought(i).map(b => b.item), ...keys.flatMap(k => [FOODS[k]!.name, ...(FOODS[k]!.aka ?? [])]), v.note])].filter(n => n && n !== v.food);
    const text = [v.amount?.text, v.food].filter(Boolean).join(' ');
    return other.length ? [text, other.join(' ')] : text;
  });
}

/** Catalog keys of what a recipe uses. */
const ownFoods = (e: Entry): string[] => [...new Set(e.recipes.flatMap(r => (r.lines ? r.lines.flatMap(l => foodsIn(l.item)) : shoppingList(r).flatMap(eachBought).map(b => findFood(b.item) ?? ''))).filter(Boolean))];
/** The same, with the broader foods above them. */
const foodsOf = (e: Entry): string[] => [...new Set(ownFoods(e).flatMap(lineage))];

const card = (e: Entry): Card => ({
  id: e.id, href: e.saved ? `${e.id}.html` : e.url, title: e.title, source: e.source, tags: e.tags, minutes: e.totalMinutes,
  image: widthsOf.get(e.id), saved: e.saved, about: e.held ?? (e.description.slice(0, 180) || undefined), lines: e.recipes.flatMap(searchLines), foods: foodsOf(e),
});

function people(f: Finding, notes: Note[]): string {
  const [tried, said, against] = countPeople(f, notes);
  return [tried && `${tried} tried it`, said && `${said} ${tried ? 'more ' : ''}mentioned it`, against && `${against} ${against === 1 ? 'disagrees' : 'disagree'}`].filter(Boolean).join(', ');
}

function recipeData(e: Entry, uses: Map<string, number>): RecipeData {
  const recipes = e.structured ? e.recipes.map(r => ({ ...r, readers: r.readers?.map(f => ({ ...f, people: people(f, e.notes) })) })) : e.recipes;
  const structured = e.structured ? recipes : [];
  const rows = structured.flatMap(r => [
    ...r.steps.flatMap(s => s.ingredients ?? []),
    ...(r.readers ?? []).flatMap(f => f.change ?? []).flatMap(c => [...(c.add ? [c.add] : []), ...(c.set?.item ? [{ item: String(c.set.item) }] : [])]),
  ]);
  const foods = new Set(rows.flatMap(i => ('from' in i ? [] : eachBought(i))).flatMap(b => { const key = findFood(b.item) ?? ''; return [...lineage(key), ...(FOODS[key]?.choose ?? [])]; }));
  const cited = new Set(structured.flatMap(r => [...r.steps, ...(r.notes ?? []), ...(r.before ?? [])]).flatMap(x => x.source ?? []));
  return {
    id: e.id, title: e.title, url: e.url, source: e.source, author: e.author, description: e.description || undefined, tags: e.tags, image: widthsOf.get(e.id),
    minutes: e.totalMinutes, yield: e.yield, video: e.video, recipes, structured: e.structured,
    original: Object.fromEntries([...e.original].filter(([n]) => cited.has(n))),
    corrections: e.corrections, incomplete: e.incomplete, full: e.full, held: e.held, basis: e.basis,
    sourceLines: e.structured ? e.scraped.map(r => ({ name: r.name, lines: (r.lines ?? []).map(l => l.item) })) : [],
    notes: e.notes.length,
    // The rarer foods say more about a recipe than onions do.
    more: ownFoods(e).filter(k => !FOODS[k]!.staple && uses.get(k)! > 1).sort((a, b) => uses.get(a)! - uses.get(b)!).slice(0, 8).map(k => ({ key: k, name: FOODS[k]!.name, count: uses.get(k)! })),
    text: e.recipes.length ? [] : e.text,
    edit: `${REPO}/blob/main/links.md?plain=1#L${e.linksLine}`, repo: REPO, allTags, otherTags: learned.others.get(e.id) ?? [],
    foods: Object.fromEntries([...foods].map(k => [k, FOODS[k]!])),
  };
}

/**
 * A small photo to show at once, and full-quality ones up to the size of the original. Quality 70 was the lowest
 * that looked the same as the originals side by side. Encoding is slow, so finished photos are kept between builds.
 */
const SMALL = { width: 400, quality: 45 };
const FULL = { widths: [700, 1100, 1600], quality: 70 };
const widthsOf = new Map<string, number[]>();

async function images(entries: Entry[]): Promise<void> {
  const cache = 'node_modules/.cache/pocket-photos';
  mkdirSync(cache, { recursive: true });
  const queue = entries.filter(e => e.image);
  const worker = async () => {
    for (let e = queue.pop(); e; e = queue.pop()) {
      try {
        const file = readFileSync(e.image!);
        const kept = `${cache}/${createHash('sha256').update(file).digest('hex').slice(0, 16)}`;
        const make = async (width: number, quality: number, name: string) => {
          const from = `${kept}-${width}q${quality}.avif`;
          if (!existsSync(from)) await sharp(file).rotate().resize(width, Math.round((width * 2) / 3), { fit: 'cover' }).avif({ quality, effort: 2 }).toFile(from);
          copyFileSync(from, `${OUT}/img/${e.id}-${name}.avif`);
        };
        const { width = 0, height = 0, orientation = 1 } = await sharp(file).metadata();
        const [w, h] = orientation > 4 ? [height, width] : [width, height];
        // The largest 3 by 2 photo the original has, so nothing is blown up.
        const most = Math.floor(Math.min(w, h * 1.5));
        const widths = [...FULL.widths.filter(x => x < most), Math.min(most, FULL.widths.at(-1)!)];
        await make(Math.min(SMALL.width, most), SMALL.quality, 'small');
        for (const x of widths) await make(x, FULL.quality, String(x));
        widthsOf.set(e.id, [...new Set(widths)]);
      } catch (error) {
        console.warn(`No photo for ${e.title}: ${error instanceof Error ? error.message : error}`);
      }
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
}

const entries = loadEntries();
const learned = learnTags(entries);
const tagCounts = new Map<string, number>();
for (const e of entries) for (const t of e.tags) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
const allTags = [...tagCounts].sort((a, b) => b[1] - a[1]);
for (const dir of ['assets', 'img']) rmSync(`${OUT}/${dir}`, { recursive: true, force: true });
for (const dir of ['assets', 'img']) mkdirSync(`${OUT}/${dir}`, { recursive: true });
await images(entries);
const built = await Bun.build({ entrypoints: ['scripts/site/app/client.tsx'], minify: true, define: { 'process.env.NODE_ENV': '"production"' } });
if (!built.success) throw new AggregateError(built.logs, 'Could not build the page scripts');

const cards = entries.map(card);
const uses = new Map<string, number>();
for (const c of cards) for (const k of c.foods) uses.set(k, (uses.get(k) ?? 0) + 1);
const foods: FoodRow[] = [...uses.keys()].map(key => ({ key, name: FOODS[key]!.plural ?? FOODS[key]!.name, aisle: FOODS[key]!.aisle, staple: FOODS[key]!.staple, under: lineage(key).slice(1).find(k => uses.has(k)), aka: FOODS[key]!.aka?.join(' ') }));
const place = new Map(foods.map((f, n) => [f.key, n]));

const font = asset('font.woff2', readFileSync(`node_modules/@fontsource-variable/atkinson-hyperlegible-next/files/${FONT}`));
// "optional" uses the font only if it is there at once, so text never waits for it or jumps when it arrives.
// Pages fetch it early unless the connection is slow, where it would hold up everything else.
const face = `@font-face{font-family:'Atkinson Hyperlegible Next Variable';font-weight:200 800;font-display:optional;src:url(${font}) format('woff2')}`;
const css = (await Bun.build({ entrypoints: ['scripts/site/style.css'], minify: true })).outputs[0]!;
const assets: Assets = {
  font, css: face + (await css.text()).trim(), client: asset('client.js', await built.outputs[0]!.text()),
  // Names and tags first, so the list is useful before the much larger ingredient lines arrive.
  library: asset('library.json', JSON.stringify({ cards: cards.map(({ lines, foods: keys, ...c }) => ({ ...c, foods: keys.map(k => place.get(k)) })), foods })),
  lines: asset('lines.json', JSON.stringify(cards.map(c => c.lines))),
};
copyFileSync('scripts/site/app/sw.js', `${OUT}/sw.js`);

writeFileSync(`${OUT}/index.html`, page(assets, {
  title: 'Basted Pocket', className: 'home',
  data: { home: { cards: cards.slice(0, 24).map(c => ({ ...c, lines: [], foods: [] })), total: cards.length, tags: allTags } },
  head: '<link rel="alternate" type="application/json" href="index.json">\n<link rel="alternate" type="text/plain" title="For AI agents" href="llms.txt">\n',
}));
writeFileSync(`${OUT}/ingredients.html`, page(assets, {
  title: 'Ingredients - Basted Pocket', className: 'ingredients',
  data: { ingredients: { aisles: byAisle(foods.filter(f => !f.under), uses, () => 12).map(a => ({ ...a, rows: a.rows.map(({ aka, ...r }) => r) })), total: foods.length } },
}));
const pages = entries.filter(e => e.saved);
for (const e of pages) {
  writeFileSync(`${OUT}/${e.id}.html`, page(assets, {
    title: `${e.title} - Basted Pocket`, className: 'recipe-page', data: { recipe: recipeData(e, uses) },
    head: `<link rel="alternate" type="application/json" href="${e.id}.json">\n<link rel="alternate" type="text/markdown" href="${e.id}.md">\n`,
  }));
}
writeExports(entries, OUT);
await writeExplore(entries, OUT, assets.css);
// The phone app offers tags for a new recipe with this.
writeFileSync(`${OUT}/tag-model.json`, JSON.stringify(learned.model));
keepOldAddresses(OUT, entries, [...tagCounts.keys()]);
console.log(`Built ${OUT}: ${entries.length} links, ${pages.length} pages, ${pages.filter(e => e.structured).length} with step-by-step ingredients`);
