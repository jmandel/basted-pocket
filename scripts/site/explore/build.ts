/** The data behind explore.html: a map of the photos, how each recipe comes together, and what batters and doughs are made of. */
import { createHash } from 'crypto';
import { readdirSync, readFileSync, writeFileSync } from 'fs';
import sharp from 'sharp';
import { eachBought, isMade, madeBy, shoppingList, type Entry } from '../data.ts';
import { findFood, FOODS, lineage } from '../foods.ts';
import { plainSentence } from '../lines.ts';
import { grams } from '../weights.ts';
import { spread, toGrid } from './layout.ts';

export interface MapTile { id: string; title: string; tags: string[]; x: number; y: number; n: number }
export interface FlowStep { title: string; uses: string[]; from: number[]; active?: number; wait?: number | string; optional?: boolean }
export interface Flow { id: string; title: string; steps: FlowStep[] }
export const PARTS = ['Flour', 'Butter and oil', 'Milk, water and other liquid', 'Sugar', 'Eggs'] as const;
export interface Mix { id: string; title: string; kind: string; grams: number[] }
export interface ExploreData { map: { columns: number; rows: number; tiles: MapTile[]; places: Array<{ name: string; x: number; y: number }> }; flows: Flow[]; mixes: Mix[] }

const TILE = 96;
const photoOf = (e: Entry) => readdirSync(`archive/${e.id}`).map(f => `archive/${e.id}/${f}`).find(f => /\/image\.\w+$/.test(f));

function photoMap(entries: Entry[]): ExploreData['map'] & { order: Entry[] } {
  // A picture several links share is a site's logo, not a dish.
  const same = new Map<string, number>();
  const print = (e: Entry) => createHash('sha1').update(readFileSync(photoOf(e)!)).digest('hex');
  const pictured = entries.filter(e => e.image && e.recipes.length && photoOf(e));
  for (const e of pictured) same.set(print(e), (same.get(print(e)) ?? 0) + 1);
  const shown = pictured.filter(e => same.get(print(e)) === 1);
  const foods = shown.map(e => new Set(e.recipes.flatMap(shoppingList).flatMap(eachBought).flatMap(b => lineage(findFood(b.item) ?? '')).filter(k => !FOODS[k]!.staple)));
  const uses = new Map<string, number>();
  for (const f of foods) for (const k of f) uses.set(k, (uses.get(k) ?? 0) + 1);
  // Rare foods say more than common ones, and a tag says more than one food.
  const vectors = shown.map((e, i) => new Map([...[...foods[i]!].filter(k => uses.get(k)! > 1).map(k => [k, Math.log(shown.length / uses.get(k)!)] as const), ...e.tags.filter(t => t !== 'tried-and-true' && t !== 'potluck').map(t => [`#${t}`, 6] as const)]));
  const columns = 17;
  const rows = Math.ceil(shown.length / columns);
  const cells = toGrid(spread(vectors), columns, rows);
  const tiles = shown.map((e, n) => ({ id: e.id, title: e.title, tags: e.tags, x: cells[n]![0], y: cells[n]![1], n }));
  // A name where a kind of dish is thickest, if it really gathers somewhere, and not on top of another name.
  const places: ExploreData['map']['places'] = [];
  for (const [tag, name] of [['soup', 'Soups'], ['noodles', 'Noodles'], ['fish', 'Fish'], ['cake', 'Cakes'], ['cookies', 'Cookies'], ['bread', 'Breads'], ['salad', 'Salads'], ['brunch', 'Brunch'], ['maangchi', 'Maangchi'], ['egg', 'Eggs'], ['dessert', 'Desserts'], ['side', 'Sides']] as const) {
    const all = tiles.filter(t => t.tags.includes(tag));
    const around = (t: MapTile) => tiles.filter(o => Math.hypot(o.x - t.x, o.y - t.y) <= 2.3);
    const best = all.map(t => ({ t, share: around(t).filter(o => o.tags.includes(tag)).length / around(t).length })).sort((a, b) => b.share - a.share)[0];
    if (best && best.share >= 0.4 && !places.some(p => Math.abs(p.y - best.t.y) < 1.6 && Math.abs(p.x - best.t.x) < 5)) places.push({ name, x: best.t.x, y: best.t.y });
  }
  return { columns, rows, tiles, places, order: shown };
}

const flows = (entries: Entry[]): Flow[] => entries.filter(e => e.structured).flatMap(e => e.recipes.map(r => ({
  id: e.id, title: r.name,
  steps: r.steps.map(s => ({
    title: plainSentence(s.title ?? s.instruction.slice(0, 60)),
    uses: [...new Set((s.ingredients ?? []).flatMap(i => (isMade(i) ? [] : [eachBought(i)[0]!.item + ('or' in i && i.or.length > 1 ? ` or ${[i.or[1]!].flat()[0]!.item}` : '')])))],
    from: [...new Set((s.ingredients ?? []).flatMap(i => (isMade(i) ? [r.steps.findIndex(x => madeBy(x).includes(i.from))] : [])).filter(n => n >= 0))],
    active: s.minutes?.active, wait: s.minutes?.wait, optional: s.optional,
  })),
}))).filter(f => f.steps.length > 2);

const partOf = (food: string): number => {
  const all = lineage(food);
  const is = (r: RegExp) => all.some(k => r.test(k));
  return is(/(^|-)flour$|starch$|^cornmeal$/) ? 0 : is(/^butter$|(^|-)oil$|shortening|^ghee$|^lard$/) ? 1 : is(/(^|-)sugar$|^honey$|syrup$|^molasses$/) ? 3 : is(/^egg(-|$)/) ? 4 : is(/milk$|^water$|cream$|yogurt$|juice$|^coffee$/) ? 2 : -1;
};

function mixes(entries: Entry[]): Mix[] {
  const kinds: Array<[RegExp, string]> = [[/pancake|waffle|crepe/i, 'Pancakes'], [/cookie|shortbread|biscotti/i, 'Cookies'], [/cake|buckle|muffin|marble loaf/i, 'Cakes'], [/bread\b|rolls|buns?\b|focaccia|babka|loaf|donut|doughnut|shokupan/i, 'Breads and buns']];
  return entries.filter(e => e.structured).flatMap(e => e.recipes.flatMap(r => {
    const kind = kinds.find(([find]) => find.test(r.name) || find.test(e.title))?.[1];
    // A cheesecake is mostly cheese, which is not one of the five.
    if (!kind || e.recipes.length > 2 || /cheesecake/i.test(r.name)) return [];
    const list = shoppingList(r);
    const weigh = (rows: typeof list) => {
      const sum = PARTS.map(() => 0);
      let unknown = false;
      for (const i of rows) {
        const b = eachBought(i)[0]!;
        const part = partOf(findFood(b.item) ?? '');
        if (part < 0 || i.optional) continue;
        const g = grams(b);
        if (g) sum[part]! += (g.low + g.high) / 2; else if (b.qty) unknown = true;
      }
      return { sum, unknown };
    };
    // Only the batter or dough: the part with the most flour, without its frosting or filling.
    const parts = [...new Set(list.map(i => i.part))].map(p => weigh(list.filter(i => i.part === p))).sort((a, b) => b.sum[0]! - a.sum[0]!);
    const best = parts[0];
    return best && !best.unknown && best.sum[0]! >= 60 && best.sum.filter(Boolean).length >= 3 ? [{ id: e.id, title: r.name, kind, grams: best.sum.map(Math.round) }] : [];
  }));
}

export async function writeExplore(entries: Entry[], out: string, css: string): Promise<void> {
  const { order, ...map } = photoMap(entries);
  const side = Math.ceil(Math.sqrt(order.length));
  const small = await Promise.all(order.map(async (e, n) => ({ input: await sharp(photoOf(e)!).resize(TILE, TILE, { fit: 'cover', position: 'attention' }).toBuffer(), left: (n % side) * TILE, top: Math.floor(n / side) * TILE })));
  await sharp({ create: { width: side * TILE, height: side * TILE, channels: 3, background: '#e5e7eb' } }).composite(small).webp({ quality: 62 }).toFile(`${out}/img/map.webp`);

  const data: ExploreData = { map, flows: flows(entries), mixes: mixes(entries) };
  const built = await Bun.build({ entrypoints: ['scripts/site/explore/page.ts'], minify: true });
  const style = (await Bun.build({ entrypoints: ['scripts/site/explore/style.css'], minify: true })).outputs[0]!;
  writeFileSync(`${out}/explore.html`, `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Explore - Basted Pocket</title>
<style>${css}${await style.text()}</style></head>
<body class="explore"><header class="top"><div class="wrap"><a class="brand" href="./" aria-label="Basted Pocket">👨‍🍳 <span>Basted Pocket</span></a><nav><a href="./">Recipes</a><a href="ingredients.html">Ingredients</a><a href="explore.html" aria-current="page">Explore</a></nav></div></header>
<main class="wrap">
<section id="map"><h2>Everything you’ve saved</h2><p>Dishes that share ingredients and tags sit near each other. Tap anywhere to see what’s there, or slide across.</p><div class="tags" role="group" aria-label="Show where these are"></div><div class="map-and-close-up"><div class="sheet" tabindex="0" role="application" aria-label="Map of dishes. The arrow keys move around it." style="--columns:${map.columns};--rows:${map.rows};--side:${side};--map:url(img/map.webp)"></div><div class="close-up" aria-live="polite"></div></div></section>
<section id="flow"><h2>How a dish comes together</h2><p>Each line is something you make. Lines side by side can be under way together, and they join where one goes into the next.</p><form><div class="find"><input type="search" role="combobox" aria-expanded="false" aria-controls="dishes" aria-autocomplete="list" aria-label="Find a recipe" placeholder="Find a recipe" autocomplete="off" autocapitalize="none" enterkeyhint="go"><ul id="dishes" role="listbox" aria-label="Recipes" hidden></ul></div><button class="plain" type="button">Surprise me</button></form><div class="dish"></div><p class="key"><span class="dot"></span> you’re working <span class="dot open"></span> it looks after itself</p><div class="lines"></div></section>
<section id="mix"><h2>What’s in the batter</h2><p>The share of each by weight, leaving out chocolate, nuts, fruit and everything else. Frostings and fillings aren’t counted.</p><div class="legend"></div><label>Sort by <select></select></label><div class="bars"></div></section>
</main><div class="tip" hidden></div>
<script type="application/json" id="data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script><script type="module">${(await built.outputs[0]!.text()).replace(/<\/script/g, '<\\/script')}</script></body></html>
`);
  console.log(`Built explore.html: ${map.tiles.length} photos, ${data.flows.length} recipes, ${data.mixes.length} batters and doughs`);
}
