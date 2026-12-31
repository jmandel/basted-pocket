#!/usr/bin/env bun
/**
 * Fills archive/<id>/ from a page someone saved in their own browser (Chrome: Share or Download, a .mht file),
 * for a site that does not let the build read it. The link has to be in links.md already.
 *   bun run from-copy <file.mht...>
 * Such a file holds no recipe data, so the recipe is rebuilt from what the page shows. Only New York Times Cooking is known so far.
 * Nothing else is taken, because a saved page also shows its reader's account and what they looked at before.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { chromium } from 'playwright';
import { parseLinksMarkdown } from './parseLinks.ts';

interface Part { type: string; at: string; body: Buffer }

function readParts(file: string): Part[] {
  const raw = readFileSync(file).toString('latin1');
  const boundary = raw.match(/boundary="([^"]+)"/)?.[1];
  if (!boundary) throw new Error(`${file} is not a saved page`);
  return raw.split(`--${boundary}`).slice(1, -1).map(part => {
    const gap = part.search(/\r?\n\r?\n/);
    const head = part.slice(0, gap).replace(/\r?\n[ \t]+/g, ' ');
    const text = part.slice(gap).replace(/^\r?\n\r?\n/, '');
    const field = (name: string) => head.match(new RegExp(`^${name}:\\s*(.+)$`, 'im'))?.[1]?.trim() ?? '';
    const how = field('Content-Transfer-Encoding').toLowerCase();
    const body = how === 'base64' ? Buffer.from(text, 'base64')
      : how === 'quoted-printable' ? Buffer.from(text.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1')
        : Buffer.from(text, 'latin1');
    return { type: field('Content-Type').split(';')[0]!, at: field('Content-Location'), body };
  });
}

const samePage = (a: string, b: string) => { const [x, y] = [new URL(a), new URL(b)]; return x.host === y.host && x.pathname.replace(/\/$/, '') === y.pathname.replace(/\/$/, ''); };

const links = parseLinksMarkdown();
const browser = await chromium.launch();
// Offline and without scripts: only the file is read.
const context = await browser.newContext({ offline: true, javaScriptEnabled: false });
for (const file of process.argv.slice(2)) {
  const parts = readParts(file);
  const main = parts.find(p => p.type === 'text/html')!;
  const link = links.find(l => l.original_url === main.at) ?? links.find(l => samePage(l.original_url, main.at));
  if (!link) throw new Error(`${main.at} is not in links.md. Add it first.`);
  if (new URL(main.at).host !== 'cooking.nytimes.com') throw new Error(`How ${new URL(main.at).host} lays out a recipe is not known yet. Add it here.`);
  if (existsSync(`recipes/${link.id}.json`)) throw new Error(`recipes/${link.id}.json cites the page saved before, so that page is not replaced`);

  const page = await context.newPage();
  await page.route('**', r => r.abort());
  await page.setContent(main.body.toString('utf8'), { waitUntil: 'commit' });
  const found = await page.evaluate(() => {
    const text = (e?: Element | null) => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
    const all = (find: string, within: ParentNode = document) => [...within.querySelectorAll(find)];
    const meta = (name: string) => document.querySelector<HTMLMetaElement>(`meta[property="${name}"], meta[name="${name}"]`)?.content.trim();
    // Rows under the heading above them.
    const grouped = (rows: Element[], isHeading: (e: Element) => boolean) => rows.reduce<Array<{ name: string; items: string[] }>>((groups, e) => {
      if (isHeading(e)) groups.push({ name: text(e).replace(/:$/, ''), items: [] });
      else { if (!groups.length) groups.push({ name: '', items: [] }); groups.at(-1)!.items.push(text(e)); }
      return groups;
    }, []);
    const shown = text(document.body);
    return {
      name: text(document.querySelector('h1')),
      about: meta('og:description') ?? meta('description') ?? '',
      // After the title, since the menu has a "By Meal".
      author: all('h1 ~ *, h1 ~ * *, :has(> h1) ~ *, :has(> h1) ~ * *').map(text).find(t => /^By [A-Z]/.test(t) && t.length < 80)?.slice(3).replace(/(Updated|Published).*/, ''),
      image: meta('og:image'),
      yield: text(document.querySelector('[class*="ingredients_recipeYield"]')).replace(/^Yield:\s*/, ''),
      time: shown.match(/Ready In\s*((?:\d+\s*(?:hr|hours?|min|minutes?)\.?\s*)+)/)?.[1] ?? '',
      ingredients: grouped(all('[class*="ingredientgroup_name"], [class*="ingredient_ingredient__"]'), e => e.className.includes('ingredientgroup_name')),
      steps: grouped(all('[class*="preparation_stepGroupName"], [class*="preparation_stepContent"]'), e => e.className.includes('preparation_stepGroupName')),
      tips: all('[class*="tips_tipsItem"]').map(text),
      introduction: all('p').map(text).filter(t => t.length > 200)[0] ?? '',
      comments: all('[class*="note_note__"]').map(n => ({ author: text(n.querySelector('[class*="note_noteOwner"]')), text: all('[class*="note_noteBody"] > p', n).map(text).join(' ') })).filter(c => c.text),
    };
  });
  await page.close();
  const count = (groups: Array<{ items: string[] }>) => groups.reduce((n, g) => n + g.items.length, 0);
  if (!found.name || !count(found.ingredients) || !count(found.steps)) throw new Error(`${file}: no recipe was found. The site may have changed its layout.`);

  const hours = Number(found.time.match(/(\d+)\s*h/)?.[1] ?? 0);
  const minutes = Number(found.time.match(/(\d+)\s*m/)?.[1] ?? 0);
  const step = (t: string) => ({ '@type': 'HowToStep', text: t });
  const recipe = {
    '@context': 'https://schema.org', '@type': 'Recipe', name: found.name,
    author: found.author && { '@type': 'Person', name: found.author },
    description: found.introduction || found.about, image: found.image, recipeYield: found.yield,
    totalTime: hours || minutes ? `PT${hours}H${minutes}M` : undefined,
    recipeIngredient: found.ingredients.flatMap(g => g.items),
    recipeInstructions: found.steps.flatMap<object>(g => g.name ? [{ '@type': 'HowToSection', name: g.name, itemListElement: g.items.map(step) }] : g.items.map(step)),
    comment: found.comments.map(c => ({ '@type': 'Comment', author: { '@type': 'Person', name: c.author }, text: c.text })),
  };

  const folder = `archive/${link.id}`;
  mkdirSync(folder, { recursive: true });
  // The photo's address is public. The one inside the file is a small version of it.
  const photo = found.image && await fetch(found.image, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LinkHarbor/1.0; +https://github.com/jmandel/basted-pocket)' }, signal: AbortSignal.timeout(20000) })
    .then(async r => (r.ok && r.headers.get('content-type')?.startsWith('image/') ? Buffer.from(await r.arrayBuffer()) : undefined)).catch(() => undefined);
  const small = parts.filter(p => p.type.startsWith('image/') && found.image && p.at.includes(found.image.split('/').at(-2)!)).sort((a, b) => b.body.length - a.body.length)[0]?.body;
  if (photo ?? small) writeFileSync(`${folder}/image.jpg`, (photo ?? small)!);
  const html = (t: string) => `<p>${t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`;
  const groups = found.ingredients.filter(g => g.name).map(g => `${g.name}: ${g.items.join('; ')}`);
  writeFileSync(`${folder}/data.json`, JSON.stringify({
    id: link.id, original_url: link.original_url, canonical_url: link.canonical_url, fetched_title: found.name,
    main_text_content: found.introduction || found.about,
    main_html_content: [...groups, ...found.tips.map(t => `Tip: ${t}`)].map(html).join('\n'),
    author: found.author, key_image_url: found.image, ...((photo ?? small) && { local_image_path: `${folder}/image.jpg` }),
    json_ld_objects: [recipe], scraping_timestamp: new Date().toISOString(), scraping_status: 'scraped', failure_count: 0, saved_from: 'copy',
  }, null, 2));
  console.log(`${link.id} ${found.name}: ${count(found.ingredients)} ingredients, ${count(found.steps)} steps, ${found.tips.length} tips, ${found.comments.length} comments, photo ${photo ? 'full size' : small ? 'small' : 'none'}`);
}
await browser.close();
