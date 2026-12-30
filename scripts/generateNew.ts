#!/usr/bin/env bun
/** Builds the redesigned site into dist/new. */
import { copyFileSync, mkdirSync, writeFileSync } from 'fs';
import sharp from 'sharp';
import type { RecipeData } from './new/app/Recipe.tsx';
import type { Card } from './new/app/search.ts';
import { drawHome, drawRecipe } from './new/app/server.tsx';
import { eachBought, loadEntries, shoppingList, type Entry, type Recipe } from './new/data.ts';
import { writeExports } from './new/export.ts';
import { findFood, FOODS, lineage } from './new/foods.ts';
import { view } from './new/lines.ts';

const OUT = 'dist/new';
const REPO = 'https://github.com/jmandel/basted-pocket';
const FONT = 'atkinson-hyperlegible-next-latin-wght-normal.woff2';

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function document(o: { title: string; className: string; head: string; html: string; data: unknown }): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(o.title)}</title>
<link rel="preload" href="assets/${FONT}" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="assets/style.css">
${o.head}</head>
<body class="${o.className}">
<div id="app">${o.html}</div>
<script type="application/json" id="data">${JSON.stringify(o.data).replace(/</g, '\\u003c')}</script>
<script type="module" src="assets/client.js"></script>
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

const card = (e: Entry): Card => ({
  id: e.id, href: e.saved ? `${e.id}.html` : e.url, title: e.title, source: e.source, tags: e.tags, minutes: e.totalMinutes,
  image: !!e.image, saved: e.saved, about: e.description.slice(0, 180) || undefined, lines: e.recipes.flatMap(searchLines),
});

function recipeData(e: Entry): RecipeData {
  const structured = e.structured ? e.recipes : [];
  const rows = structured.flatMap(r => [
    ...r.steps.flatMap(s => s.ingredients ?? []),
    ...(r.readers ?? []).flatMap(f => f.change ?? []).flatMap(c => [...(c.add ? [c.add] : []), ...(c.set?.item ? [{ item: String(c.set.item) }] : [])]),
  ]);
  const foods = new Set(rows.flatMap(i => ('from' in i ? [] : eachBought(i))).flatMap(b => lineage(findFood(b.item) ?? '')));
  const cited = new Set(structured.flatMap(r => [...r.steps, ...(r.notes ?? [])]).flatMap(x => x.source ?? []));
  return {
    id: e.id, title: e.title, url: e.url, source: e.source, author: e.author, description: e.description || undefined, tags: e.tags, image: !!e.image,
    minutes: e.totalMinutes, yield: e.yield, video: e.video, recipes: e.recipes, structured: e.structured,
    original: Object.fromEntries([...e.original].filter(([n]) => cited.has(n))),
    corrections: e.corrections, basis: e.basis,
    sourceLines: e.structured ? e.scraped.map(r => ({ name: r.name, lines: (r.lines ?? []).map(l => l.item) })) : [],
    notes: e.notes, text: e.recipes.length ? [] : e.text,
    edit: `${REPO}/blob/main/links.md?plain=1#L${e.linksLine}`,
    foods: Object.fromEntries([...foods].map(k => [k, FOODS[k]!])),
  };
}

async function images(entries: Entry[]): Promise<number> {
  const queue = entries.filter(e => e.image);
  let failed = 0;
  const worker = async () => {
    for (let e = queue.pop(); e; e = queue.pop()) {
      try {
        const photo = sharp(e.image).rotate();
        await Promise.all([
          photo.clone().resize(640, 427, { fit: 'cover' }).webp({ quality: 70 }).toFile(`${OUT}/img/${e.id}-card.webp`),
          photo.clone().resize({ width: 1200, withoutEnlargement: true }).webp({ quality: 74 }).toFile(`${OUT}/img/${e.id}-full.webp`),
        ]);
      } catch (error) {
        failed++;
        console.warn(`No photo for ${e.title}: ${error instanceof Error ? error.message : error}`);
        e.image = undefined;
      }
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return failed;
}

// Links whose page could not be saved have nothing to choose by, so they come last.
// Links whose page could not be saved have nothing to choose by, so they come last.
const entries = loadEntries().sort((a, b) => Number(b.saved) - Number(a.saved));
for (const dir of ['assets', 'img']) mkdirSync(`${OUT}/${dir}`, { recursive: true });
await images(entries);
const built = await Bun.build({ entrypoints: ['scripts/new/app/client.tsx'], outdir: `${OUT}/assets`, minify: true, define: { 'process.env.NODE_ENV': '"production"' } });
if (!built.success) throw new AggregateError(built.logs, 'Could not build the page scripts');
copyFileSync(`node_modules/@fontsource-variable/atkinson-hyperlegible-next/files/${FONT}`, `${OUT}/assets/${FONT}`);
const face = `@font-face{font-family:'Atkinson Hyperlegible Next Variable';font-weight:200 800;font-display:swap;src:url(${FONT}) format('woff2')}\n`;
writeFileSync(`${OUT}/assets/style.css`, face + (await Bun.file('scripts/new/style.css').text()));

const cards = entries.map(card);
writeFileSync(`${OUT}/index.html`, document({
  title: 'Basted Pocket', className: 'home', html: drawHome(cards), data: { cards },
  head: '<link rel="alternate" type="application/json" href="index.json">\n<link rel="alternate" type="text/plain" title="For AI agents" href="llms.txt">\n',
}));
const pages = entries.filter(e => e.saved);
for (const e of pages) {
  const recipe = recipeData(e);
  writeFileSync(`${OUT}/${e.id}.html`, document({
    title: `${e.title} - Basted Pocket`, className: 'recipe-page', html: drawRecipe(recipe), data: { recipe },
    head: `<link rel="alternate" type="application/json" href="${e.id}.json">\n<link rel="alternate" type="text/markdown" href="${e.id}.md">\n`,
  }));
}
writeExports(entries, OUT);
console.log(`Built ${OUT}: ${entries.length} links, ${pages.length} pages, ${pages.filter(e => e.structured).length} with step-by-step ingredients`);
