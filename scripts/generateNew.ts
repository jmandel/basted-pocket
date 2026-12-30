#!/usr/bin/env bun
/** Builds the redesigned site into dist/new. */
import { copyFileSync, mkdirSync, writeFileSync } from 'fs';
import sharp from 'sharp';
import { writeExports } from './new/export.ts';
import { formatMinutes, isChoice, isMade, loadEntries, madeBy, shoppingList, type Bought, type Choice, type Entry, type Recipe, type Step, eachBought } from './new/data.ts';
import { others, sentence, tidy, view, type Quantity } from './new/lines.ts';
import { findFood, FOODS, lineage } from './new/foods.ts';

const OUT = 'dist/new';
const REPO = 'https://github.com/jmandel/basted-pocket';
const FONT = 'atkinson-hyperlegible-next-latin-wght-normal.woff2';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const each = <T>(list: T[], render: (item: T, i: number) => string) => list.map(render).join('');

function layout(o: { title: string; bodyClass: string; id?: string; search: string; head?: string; main: string; script: string; data?: string }): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(o.title)}</title>
<link rel="preload" href="assets/${FONT}" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="assets/style.css">
${o.head ?? ''}</head>
<body class="${o.bodyClass}"${o.id ? ` data-id="${o.id}"` : ''}>
<header class="top"><div class="wrap">
<a class="brand" href="./">👨‍🍳 Basted Pocket</a>
<form class="search" action="./" role="search"><input id="q" name="q" type="search" placeholder="${o.search}" aria-label="${o.search}" autocomplete="off" enterkeyhint="search"></form>
</div></header>
${o.main}
${o.data ?? ''}<script type="module" src="assets/${o.script}"></script>
</body>
</html>
`;
}

const tagLinks = (tags: string[]) => each(tags, t => `<a href="./?tag=${encodeURIComponent(t)}" data-tag="${esc(t)}">${esc(t)}</a>`);

function card(e: Entry, i: number): string {
  const href = e.saved ? `${e.id}.html` : e.url;
  return `<li class="card" id="c-${e.id}">
${e.image ? `<img src="img/${e.id}-card.webp" alt="" width="640" height="427"${i < 3 ? '' : ' loading="lazy"'} decoding="async">\n` : ''}<h2><a href="${esc(href)}">${esc(e.title)}</a></h2>
<p class="meta">${e.totalMinutes ? `<b>${formatMinutes(e.totalMinutes)}</b>` : ''}<span>${esc(e.source)}</span></p>
<p class="match" hidden></p>
${e.saved ? (e.description ? `<p class="about">${esc(e.description.slice(0, 180))}</p>` : '') : `<p class="about">This page could not be saved. The link opens ${esc(e.source)}.</p>`}
${e.tags.length ? `<p class="in">${tagLinks(e.tags)}</p>` : ''}
</li>`;
}

function homePage(entries: Entry[]): string {
  const counts = new Map<string, number>();
  for (const e of entries) for (const t of e.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  const tags = [...counts].sort((a, b) => b[1] - a[1]);
  const data = entries.map(e => ({
    id: e.id, t: e.title, g: e.tags, s: e.source, m: e.totalMinutes,
    i: e.recipes.flatMap(searchLines),
  }));
  return layout({
    title: 'Basted Pocket', bodyClass: 'home',
    head: '<link rel="alternate" type="application/json" href="index.json">\n<link rel="alternate" type="text/plain" title="For AI agents" href="llms.txt">\n', search: 'Search dishes and ingredients', script: 'home.js',
    main: `<main class="wrap">
<div class="tags" role="group" aria-label="Tags">${each(tags, ([t, n]) => `<button class="chip" type="button" aria-pressed="false" data-tag="${esc(t)}">${esc(t)} <span>${n}</span></button>`)}</div>
<div class="bar">
<div class="count"><output id="count">${entries.length} recipes</output><button class="plain" id="clear" type="button" hidden>Clear filters</button></div>
<label>Time <select id="time"><option value="">Any</option><option value="30">30 min or less</option><option value="60">1 hour or less</option><option value="120">2 hours or less</option></select></label>
<label>Sort <select id="sort"><option value="">Newest</option><option value="quick">Quickest</option><option value="az">A to Z</option></select></label>
</div>
<p id="untimed" hidden><span></span> <button class="plain" type="button">Show them</button></p>
<p class="none" id="none" hidden>No recipes match. Try fewer words, or clear the filters.</p>
<ul class="grid" id="grid">
${entries.map(card).join('\n')}
</ul>
</main>`,
    data: `<script type="application/json" id="data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>\n`,
  });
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

/** The plural to use when scaling makes one thing into several. */
function many(i: Bought | Choice): string {
  if (isChoice(i) || !/^\d+(?: (?:whole|large|medium|small))?$/.test(i.qty ?? '')) return '';
  const food = FOODS[findFood(i.item) ?? ''];
  return food?.plural ? ` data-one="${esc(food.name)}" data-many="${esc(food.plural)}"` : '';
}

/** An amount the page can scale and show in grams. */
const amount = (q: Quantity, className = 'a') =>
  `<span class="${className}"${q.fixed ? ' data-fixed' : ''}${q.grams ? ` data-g="${q.grams.map(x => Math.round(x * 100) / 100).join(' ')}"` : ''}>${esc(q.text)}</span>`;
/** The same amount in other units, which the grams view leaves out. */
const also = (q: Quantity | undefined, before: string, after = '') => (q ? `<span class="also">${before}${q.text.split(', ').map(text => amount({ text, fixed: q.fixed })).join(', ')}${after}</span>` : '');
const words = (text: string) => sentence(text).map(p => (p.amount ? amount(p.amount) : esc(p.text))).join('');

/** The food at the left edge, its amount at the right. A choice with several amounts spells them out underneath. */
function bought(i: Bought | Choice): string {
  const v = view(i);
  const note = also(v.also, ', ') + (v.note ? `<span class="note">, ${esc(v.note)}</span>` : '') + (v.amount?.fixed ? '<span class="note">, the same for any number of servings</span>' : '');
  const detail = v.detail ? `<span class="detail">${v.detail.map(p => (p.text !== undefined ? esc(p.text) : `${amount(p.amount!)}${also(p.also, ' (', ')')} `)).join('')}</span>` : '';
  return `<span class="row">${v.amount ? `${amount(v.amount, 'amount a')} ` : ''}<span class="food"><b${many(i)}>${esc(v.food)}</b>${note}${detail}</span></span>`;
}

/** Inserts a heading whenever an item's part differs from the one before it. */
function grouped<T extends { part?: string }>(items: T[], render: (item: T, i: number) => string): string {
  return each(items, (item, i) => (item.part && item.part !== items[i - 1]?.part ? `<li class="group">${esc(item.part)}</li>` : '') + render(item, i));
}

/** Our wording and the source's, one of which shows. */
function wordings(ours: string, source: string[] | undefined, original: Map<string, string>): string {
  const theirs = source?.map(n => original.get(n)).filter(Boolean).join(' ');
  return theirs ? `<p class="ours">${words(ours)}</p><p class="theirs">${esc(theirs)}</p>` : `<p>${words(ours)}</p>`;
}

function stepItem(step: Step, n: number, recipe: Recipe, at: string, original: Map<string, string>): string {
  const maker = (name: string) => recipe.steps.findIndex(s => madeBy(s).includes(name));
  const rows = (step.ingredients ?? []).flatMap(i => {
    if (!isMade(i)) return [`<li class="rows">${bought(i)}</li>`];
    const from = maker(i.from);
    // What the last step just left in the bowl needs no reminder, unless only part of it is used.
    if (from === n - 1 && madeBy(recipe.steps[from]!).length === 1 && !i.qty && !i.note) return [];
    const note = `from step ${from + 1}${also(others(i.also), ', ')}${i.note ? `, ${esc(i.note)}` : ''}`;
    return [`<li class="rows"><span class="row">${i.qty ? `${amount({ text: tidy(i.qty) }, 'amount a')} ` : ''}<span class="food">${esc(i.from)} <span class="note">${note}</span></span></span></li>`];
  });
  // Said where the waiting starts, so it is read in time to use it.
  const meanwhile = recipe.steps.flatMap((s, k) => (step.id && s.during === step.id ? [k + 1] : []));
  return `<li class="step"><label><input type="checkbox" data-tick="${at}s${n}" aria-label="Step ${n + 1} done"><span class="n">${n + 1}</span>${step.title ? `<span class="title">${words(step.title)}</span>` : ''}</label><div>${wordings(step.instruction, step.source, original)}${rows.length ? `<ul class="uses">${rows.join('')}</ul>` : ''}${meanwhile.length ? `<p class="meanwhile">While you wait, do step ${meanwhile.join(' and step ')}.</p>` : ''}</div></li>`;
}

const needed = (n: number, k: number, line: string) => `<li><label><input class="tick" type="checkbox" data-tick="${n}i${k}">${line}</label></li>`;

function recipeSection(r: Recipe, n: number, e: Entry): string {
  const only = e.recipes.length === 1;
  const facts = [r.totalMinutes && `<b>${formatMinutes(r.totalMinutes)}</b>`, r.yield && `<span data-yield>${esc(r.yield)}</span>`].filter(Boolean).join('');
  return `<section class="recipe" id="r${n}"${only ? ' data-only="1"' : ''}>
${only ? '' : `<h2>${esc(r.name)}</h2>${facts ? `<p class="meta">${facts}</p>` : ''}`}
<div class="cook">
<div class="need">
<div class="head"><h3>Ingredients</h3><div class="scale" role="group" aria-label="Scale the amounts">${each([[0.5, '½×'], [1, '1×'], [2, '2×'], [3, '3×']] as const, ([f, label]) => `<button type="button" data-factor="${f}" aria-pressed="${f === 1}">${label}</button>`)}</div></div>
${e.structured ? '<div class="scale units" role="group" aria-label="Units"><button type="button" data-units="written" aria-pressed="true">As written</button><button type="button" data-units="grams" aria-pressed="false">Grams</button></div>\n<p class="note" data-weighed hidden></p>\n' : ''}<ul>${r.lines ? each(r.lines, (l, k) => needed(n, k, `<span class="q">${esc(l.item)}</span>`)) : grouped(shoppingList(r), (i, k) => needed(n, k, `<span class="rows">${bought(i)}</span>`))}</ul>
<button class="plain copy" type="button">Copy ingredients</button>
</div>
<div>
<div class="head"><h3>Steps</h3>${e.original.size && e.recipes.some(x => x.steps.some(s => s.source)) ? '<div class="scale wording" role="group" aria-label="Wording of the steps"><button type="button" data-wording="ours" aria-pressed="true">Rewritten</button><button type="button" data-wording="theirs" aria-pressed="false">Original</button></div>' : ''}</div>
${n === 0 ? '<p class="note" id="awake" hidden>Tick a step to keep the screen on.</p>' : ''}<p class="hint" data-rest="${e.structured ? 'Pan sizes and times are as written.' : 'Amounts written in these steps are not.'}" hidden></p>
<ol class="steps">${grouped(r.steps, (s, k) => stepItem(s, k, r, String(n), e.original))}</ol>
${each(r.notes ?? [], t => `<div class="keep">${wordings(t.text, t.source, e.original)}</div>`)}
</div>
</div>
</section>`;
}

function origin(e: Entry): string {
  if (!e.structured) return e.corrections.length ? `<div class="origin">${each(e.corrections, c => `<p>${esc(c)}</p>`)}</div>` : '';
  const from = e.basis ?? e.source;
  return `<div class="origin"><p>An AI rewrote these steps from ${esc(from)} so that each one lists its own ingredients.</p>${each(e.corrections, c => `<p>${esc(c)}</p>`)}</div>
${e.scraped.length ? `<details><summary>Original wording</summary>${each(e.scraped, r => `${e.scraped.length > 1 ? `<h3>${esc(r.name)}</h3>` : ''}<ul class="original ing">${each(r.lines ?? [], l => `<li>${esc(l.item)}</li>`)}</ul><br><ol class="original">${each(r.steps, s => `<li>${esc(s.instruction)}</li>`)}</ol>`)}</details>` : ''}`;
}

function entryPage(e: Entry): string {
  const facts = [
    e.totalMinutes && `<b>${formatMinutes(e.totalMinutes)}</b>`,
    e.yield && `<b data-yield>${esc(e.yield)}</b>`,
    `<span>${e.author ? `${esc(e.author)}, ` : ''}<a href="${esc(e.url)}">${esc(e.source)}</a></span>`,
    e.video && `<a href="${esc(e.video)}">Video</a>`,
  ].filter(Boolean).join('');
  const main = `<main class="wrap page">
<div class="lead${e.image ? '' : ' bare'}">
${e.image ? `<img src="img/${e.id}-full.webp" alt="" width="1200" height="800">` : ''}
<div>
<h1>${esc(e.title)}</h1>
<p class="meta">${facts}</p>
${e.description && !(e.text.length && !e.recipes.length) ? `<p class="about" id="about">${esc(e.description)}</p><button class="plain" id="more" type="button" aria-controls="about" hidden>Show full description</button>` : ''}
${e.tags.length ? `<p class="in">${tagLinks(e.tags)}</p>` : ''}
${e.recipes.length > 1 ? `<ul class="jump">${each(e.recipes, (r, n) => `<li><a href="#r${n}">${esc(r.name)}</a>${r.totalMinutes ? ` ${formatMinutes(r.totalMinutes)}` : ''}</li>`)}</ul>` : ''}
</div>
</div>
${each(e.recipes, (r, n) => recipeSection(r, n, e))}
${e.recipes.length ? origin(e) : e.text.length ? `<section class="saved"><h2>Text saved from the page</h2>${each(e.text, t => `<p>${esc(t)}</p>`)}</section>` : ''}
${e.notes.length ? `<details><summary>${e.notes.length} reader ${e.notes.length === 1 ? 'note' : 'notes'}</summary><ul class="notes">${each(e.notes, n => `<li>${n.author ? `<b>${esc(n.author)}</b><br>` : ''}${esc(n.text)}</li>`)}</ul></details>` : ''}
<p class="foot"><a href="${REPO}/blob/main/links.md?plain=1#L${e.linksLine}">Edit tags</a></p>
</main>`;
  return layout({ title: `${e.title} - Basted Pocket`, bodyClass: 'recipe-page', id: e.id, search: 'Search recipes', main,
    head: `<link rel="alternate" type="application/json" href="${e.id}.json">\n<link rel="alternate" type="text/markdown" href="${e.id}.md">\n`, script: 'recipe.js' });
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
const entries = loadEntries().sort((a, b) => Number(b.saved) - Number(a.saved));
for (const dir of ['assets', 'img']) mkdirSync(`${OUT}/${dir}`, { recursive: true });
await images(entries);
const built = await Bun.build({ entrypoints: ['scripts/new/home.ts', 'scripts/new/recipe.ts'], outdir: `${OUT}/assets`, minify: true });
if (!built.success) throw new AggregateError(built.logs, 'Could not build the page scripts');
copyFileSync(`node_modules/@fontsource-variable/atkinson-hyperlegible-next/files/${FONT}`, `${OUT}/assets/${FONT}`);
const face = `@font-face{font-family:'Atkinson Hyperlegible Next Variable';font-weight:200 800;font-display:swap;src:url(${FONT}) format('woff2')}\n`;
writeFileSync(`${OUT}/assets/style.css`, face + (await Bun.file('scripts/new/style.css').text()));
writeFileSync(`${OUT}/index.html`, homePage(entries));
const pages = entries.filter(e => e.saved);
for (const e of pages) writeFileSync(`${OUT}/${e.id}.html`, entryPage(e));
writeExports(entries, OUT);
console.log(`Built ${OUT}: ${entries.length} links, ${pages.length} pages, ${pages.filter(e => e.structured).length} with step-by-step ingredients`);
