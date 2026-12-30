#!/usr/bin/env bun
/**
 * Tools for the checked-in recipes in recipes/. See recipes/README.md for the format.
 *   bun run recipes todo              links with missing or odd recipe data, and links with no recipe file
 *   bun run recipes source <id>       what the scraper saved for a link (--live reads the page again)
 *   bun run recipes check [id...]     compare recipe files with their source
 */
import { existsSync, readdirSync } from 'fs';
import {
  buildEntry, findRecipes, hashRecipes, isMade, loadOverlay, loadScraped, plainText, readableText, shoppingList,
  type Overlay, type Recipe,
} from './new/data.ts';
import { findFood } from './new/foods.ts';
import { parseAmount } from './new/scale.ts';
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

async function source(id: string, live: boolean) {
  const link = links.find(l => l.id === id);
  if (!link) throw new Error(`No link in links.md has the id ${id}`);
  const data = loadScraped(id);
  const recipes = findRecipes(data);
  const page = live ? await livePage(link.original_url) : undefined;
  const entry = buildEntry(link, 0);
  console.log(JSON.stringify({
    id, url: link.original_url, title: entry.title, description: entry.description, tags: link.user_tags,
    sourceHash: hashRecipes(recipes), recipes,
    savedText: recipes.length ? undefined : readableText(data?.main_html_content ?? '').join('\n').slice(0, 14000) || plainText(data?.main_text_content),
    livePage: page && { recipes: page.recipes, text: page.recipes.length ? undefined : page.text.join('\n').slice(0, 20000) },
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

const TEMPERATURE = /(\d{2,3})\s*(?:°|º|degrees|[FC]\b)/g;
const DURATION = /(\d+)(?:\s*(?:to|-|–|or)\s*(\d+))?[\s-]*(?:minutes?|mins?|hours?|hrs?|seconds?|secs?)\b/gi;
const AMOUNT = /\d+\s*[½¼¾⅓⅔⅛⅜⅝⅞]|[½¼¾⅓⅔⅛⅜⅝⅞]|\d+\s+\d+\/\d+|\d+\/\d+|\d*\.\d+|\d+/g;

function check(overlay: Overlay, id: string): string[] {
  const errors: string[] = [];
  const allowed = new Set(['id', 'sourceHash', 'basis', 'title', 'description', 'corrections', 'recipes', 'patch']);
  for (const key of Object.keys(overlay)) if (!allowed.has(key)) errors.push(`unknown field "${key}"`);
  if (overlay.id !== id) errors.push(`id is "${overlay.id}" but the file is ${id}.json`);
  if (!links.some(l => l.id === id)) errors.push('no link in links.md has this id');
  const scraped = findRecipes(loadScraped(id));
  if (!overlay.recipes) return errors;
  if (overlay.sourceHash !== hashRecipes(scraped)) errors.push(`sourceHash should be ${hashRecipes(scraped)}; the saved page changed or the hash is missing`);
  if (!scraped.length && !overlay.basis) errors.push('no recipe was scraped, so "basis" must say where the content came from');

  for (const r of overlay.recipes) {
    const at = overlay.recipes.length > 1 ? `${r.name}: ` : '';
    const earlier = new Map<string, string | undefined>();
    const taken = new Set<string>();
    r.steps.forEach((step, n) => {
      const where = `${at}step ${n + 1}`;
      if (!step.id || !step.title) errors.push(`${where} needs an id and a title`);
      if (earlier.has(step.id!)) errors.push(`${where} repeats the id "${step.id}"`);
      if (step.during && !earlier.has(step.during)) errors.push(`${where} is during "${step.during}", which is not an earlier step`);
      for (const i of step.ingredients ?? []) {
        if (isMade(i)) {
          if (!earlier.get(i.from)) errors.push(`${where} takes from "${i.from}", which is not an earlier step that makes something`);
          taken.add(i.from);
          continue;
        }
        for (const choice of [i, ...(i.or ?? [])]) {
          if (!findFood(choice.item)) errors.push(`${where}: "${choice.item}" is not in config/foods.json`);
          if (/^\d/.test(choice.item)) errors.push(`${where}: put the amount of "${choice.item}" in qty`);
        }
      }
      earlier.set(step.id!, step.makes);
    });
    for (const [id, makes] of earlier) if (makes && !taken.has(id)) errors.push(`${at}"${makes}" from step "${id}" is never used`);
  }

  // Every number that matters in the source has to survive: ingredient amounts, temperatures and times.
  const list = overlay.recipes.flatMap(r => [...r.steps.flatMap(s => s.ingredients ?? []), ...shoppingList(r)]);
  const amounts = new Set((JSON.stringify(list).match(AMOUNT) ?? []).map(a => parseAmount(a).toFixed(2)));
  const corrected = (overlay.corrections ?? []).join(' ');
  for (const line of scraped.flatMap(r => r.lines!)) {
    const lost = (line.item.match(AMOUNT) ?? []).filter(a => !amounts.has(parseAmount(a).toFixed(2)) && !corrected.includes(a));
    if (lost.length) errors.push(`ingredient amount ${lost.join(', ')} is missing: "${line.item}"`);
  }
  const written = JSON.stringify(overlay.recipes) + corrected;
  const original = scraped.flatMap(r => r.steps).map(s => s.instruction).join(' ');
  for (const m of original.matchAll(TEMPERATURE)) if (!new RegExp(`\\b${m[1]}\\b`).test(written)) errors.push(`temperature ${m[0].trim()} is missing`);
  for (const m of original.matchAll(DURATION)) {
    for (const n of [m[1], m[2]]) if (n && !new RegExp(`\\b${n}\\b`).test(written)) errors.push(`time "${m[0]}" is missing`);
  }
  return [...new Set(errors)];
}

const [command, ...args] = process.argv.slice(2);
if (command === 'source' && args[0]) {
  await source(args[0], args.includes('--live'));
} else if (command === 'check') {
  const ids = args.length ? args : readdirSync('recipes').filter(f => f.endsWith('.json')).map(f => f.replace('.json', ''));
  let failed = 0;
  for (const id of ids) {
    const overlay = loadOverlay(id);
    const errors = overlay ? check(overlay, id) : ['recipes/' + id + '.json does not exist'];
    if (errors.length) { failed++; console.log(`${id} ${overlay?.title ?? overlay?.recipes?.[0]?.name ?? ''}\n  ${errors.join('\n  ')}`); }
  }
  console.log(`${ids.length - failed} of ${ids.length} recipe files pass`);
  process.exit(failed ? 1 : 0);
} else if (command === 'todo') {
  const rows = links.map(l => ({ l, entry: buildEntry(l, 0), found: problems(l.id), done: existsSync(`recipes/${l.id}.json`) }));
  const open = rows.filter(r => !r.done);
  for (const r of open.filter(r => r.found.length)) console.log(`${r.l.id}  ${r.entry.title} (${r.entry.source}): ${r.found.join('; ')}`);
  console.log(`\n${rows.length - open.length} links have a recipe file. ${open.filter(r => r.found.length).length} of the other ${open.length} have missing or odd data.`);
  if (args.includes('--all')) console.log(open.filter(r => !r.found.length).map(r => `${r.l.id}  ${r.entry.title}`).join('\n'));
} else {
  console.log('Usage: bun run recipes todo | source <id> [--live] | check [id...]');
}
