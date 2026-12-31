/** Plain JSON and Markdown copies of the collection, for agents and scripts. */
import { statSync, writeFileSync } from 'fs';
import { eachBought, formatMinutes, isChoice, isMade, madeBy, shoppingList, type Bought, type Choice, type Entry, type Recipe } from './data.ts';
import { findFood, FOODS, lineage } from './foods.ts';
import { plain, plainSentence } from './lines.ts';
import { writeSqlite } from './sqlite.ts';

const SITE = 'https://joshuamandel.com/basted-pocket/new/';

const foods = (e: Entry) => [...new Set(e.recipes.flatMap(shoppingList).flatMap(eachBought).map(b => findFood(b.item)).filter(k => k !== undefined))];

function summary(e: Entry) {
  return {
    id: e.id,
    title: e.title,
    page: e.saved ? `${SITE}${e.id}.html` : undefined,
    json: `${SITE}${e.id}.json`,
    markdown: `${SITE}${e.id}.md`,
    original: e.url,
    source: e.source,
    author: e.author,
    tags: e.tags,
    totalMinutes: e.totalMinutes,
    yield: e.yield,
    added: e.added,
    content: e.recipes.length ? 'recipe' : e.text.length ? 'text' : 'link',
    stepIngredients: e.structured,
    foods: e.structured ? foods(e) : undefined,
  };
}

const named = (b: Bought) => ({ ...b, food: findFood(b.item), aisle: FOODS[findFood(b.item) ?? '']?.aisle });
const withFoods = (i: Bought | Choice) => (isChoice(i) ? { ...i, or: i.or.map(o => (Array.isArray(o) ? o.map(named) : named(o))) } : named(i));

/** `ingredients` is the shopping list. In recipe files it is added up from the steps, and each entry names its food. */
const recipeJson = ({ lines, ...r }: Recipe, original?: Map<string, string>) => ({
  ...r,
  // The source's own wording of each step, beside ours.
  steps: r.steps.map(({ source, ...s }) => ({ ...s, original: source?.map(n => original?.get(n)).filter(Boolean).join(' ') || undefined })),
  notes: r.notes?.map(n => n.text),
  before: r.before?.map(n => n.text),
  ingredients: lines ? lines.map(l => ({ text: l.item })) : shoppingList(r).map(i => ({ ...withFoods(i), text: plain(i) })),
});

function full(e: Entry) {
  return {
    ...summary(e),
    description: e.description || undefined,
    video: e.video,
    recipes: e.recipes.map(r => recipeJson(r, e.original)),
    corrections: e.corrections.length ? e.corrections : undefined,
    incomplete: e.incomplete,
    wholeRecipe: e.full,
    noRecipe: e.held,
    writtenFrom: e.basis,
    originalWording: e.structured && e.scraped.length ? e.scraped.map(r => recipeJson(r)) : undefined,
    text: e.text.length ? e.text : undefined,
    readerNotes: e.notes.length ? e.notes : undefined,
  };
}

function recipeMarkdown(r: Recipe, showName: boolean): string {
  const out: string[] = [];
  const facts = [r.totalMinutes && formatMinutes(r.totalMinutes), r.yield].filter(Boolean).join(', ');
  if (showName) out.push(`## ${r.name}`, '', ...(facts ? [facts, ''] : []));
  if (r.before?.length) out.push(`${showName ? '###' : '##'} Before you start`, '', ...r.before.map(n => `${n.title ? `**${n.title}.** ` : ''}${plainSentence(n.text)}\n`));
  if (r.equipment?.length) out.push(`${showName ? '###' : '##'} Equipment`, '', ...r.equipment.map(t => `- ${[t.qty, t.item].filter(Boolean).join(' ')}${t.note ? `, ${t.note}` : ''}`), '');
  let part: string | undefined;
  out.push(`${showName ? '###' : '##'} Ingredients`, '');
  const needed = r.lines ? r.lines.map(l => ({ part: undefined, text: l.item })) : shoppingList(r).map(i => ({ part: i.part, text: plain(i) }));
  for (const i of needed) {
    if (i.part && i.part !== part) out.push(...(part ? [''] : []), `**${i.part}**`, '');
    part = i.part;
    out.push(`- ${i.text}`);
  }
  out.push('', `${showName ? '###' : '##'} Steps`, '');
  part = undefined;
  const number = (id: string) => r.steps.findIndex(s => s.id === id) + 1;
  r.steps.forEach((s, n) => {
    if (s.part && s.part !== part) out.push(...(n ? [''] : []), `**${s.part}**`, '');
    part = s.part;
    out.push(`${n + 1}. ${s.title ? `**${plainSentence(s.title)}${s.optional ? ' (optional)' : ''}.** ` : ''}${s.during ? `(During step ${number(s.during)}.) ` : ''}${plainSentence(s.instruction)}`);
    for (const a of s.asides ?? []) out.push(`   - ${{ or: 'Another way', repeat: 'Repeat', careful: 'Careful', know: 'Good to know' }[a.kind]}: ${plainSentence(a.text)}`);
    for (const i of s.ingredients ?? []) out.push(`   - ${isMade(i) ? `${[i.qty, i.from].filter(Boolean).join(' ')}, from step ${r.steps.findIndex(x => madeBy(x).includes(i.from)) + 1}${i.note ? `, ${i.note}` : ''}${i.optional ? ', optional' : ''}` : plain(i)}`);
  });
  if (r.notes?.length) out.push('', ...r.notes.flatMap(n => [`${n.title ? `**${n.title}.** ` : ''}${plainSentence(n.text)}`, '']));
  if (r.readers?.length) out.push('', `${showName ? '###' : '##'} What readers found`, '', ...r.readers.map(f => `- ${f.says}`));
  return out.join('\n') + '\n';
}

function markdown(e: Entry): string {
  const facts = [
    e.totalMinutes && `- Time: ${formatMinutes(e.totalMinutes)}`,
    e.yield && `- Yield: ${e.yield}`,
    `- Source: [${[e.author, e.source].filter(Boolean).join(', ')}](${e.url})`,
    e.tags.length && `- Tags: ${e.tags.join(', ')}`,
  ].filter(Boolean).join('\n');
  return [
    `# ${e.title}\n`,
    e.description && `${e.description}\n`,
    e.incomplete && `**This recipe is incomplete.** ${e.incomplete}\n`,
    e.held && `**There is no recipe to cook from here.** ${e.held}\n`,
    facts + '\n',
    ...e.recipes.map(r => recipeMarkdown(r, e.recipes.length > 1)),
    e.corrections.length ? `## About this version\n\n${e.corrections.join('\n\n')}\n` : '',
    e.text.length ? `## Text saved from the page\n\n${e.text.join('\n\n')}\n` : '',
    !e.saved && `The page could not be saved. Only the link is available.\n`,
  ].filter(Boolean).join('\n');
}

/** Shown in llms.txt, and run by export.test.ts. */
export const EXAMPLES: Array<[string, string]> = [
  ['Words anywhere, best match first', `SELECT l.title, l.total_minutes, l.page
FROM search JOIN links l USING (link)
WHERE search MATCH 'crispy AND tofu' ORDER BY rank LIMIT 10;`],
  ['Dinners with any kind of mushroom, up to 45 minutes, without dairy', `SELECT l.title, l.total_minutes, l.page
FROM links l JOIN tags t ON t.link = l.link AND t.tag = 'dinner'
WHERE l.total_minutes <= 45
  AND EXISTS (SELECT 1 FROM recipes r JOIN shopping_list i USING (recipe) JOIN food_groups g USING (food)
              WHERE r.link = l.link AND g.in_group = 'mushroom')
  AND NOT EXISTS (SELECT 1 FROM recipes r JOIN shopping_list i USING (recipe) JOIN allergens a USING (food)
                  WHERE r.link = l.link AND a.allergen = 'dairy' AND i.optional = 0)
ORDER BY l.total_minutes;`],
  ['What uses the most of what is in the kitchen', `WITH have(food) AS (VALUES ('egg'), ('scallion'), ('tofu'))
SELECT l.title, count(DISTINCT have.food) AS uses, l.page
FROM have JOIN food_groups g ON g.in_group = have.food JOIN shopping_list i ON i.food = g.food
JOIN recipes r USING (recipe) JOIN links l USING (link)
GROUP BY l.link ORDER BY uses DESC, l.total_minutes LIMIT 10;`],
  ['What a cup of something weighs, however it is cut, and who says so', `SELECT f.name, d.cut, d.grams_per_cup, f.weighed
FROM food_names n JOIN foods f USING (food) JOIN food_density d USING (food)
WHERE n.name = 'green onion';`],
];

function llmsTxt(entries: Entry[], databaseSize: number): string {
  const count = (test: (e: Entry) => boolean) => entries.filter(test).length;
  const tags = new Map<string, number>();
  for (const e of entries) for (const t of e.tags) tags.set(t, (tags.get(t) ?? 0) + 1);
  const example = entries.find(e => e.structured) ?? entries[0]!;
  return `# Basted Pocket

> Josh Mandel's personal collection of ${entries.length} saved recipe links, with ingredients, steps, times, tags and photos. Use it to choose what to cook, scale a recipe, or make a shopping list.

Everything is a static file, read with a plain GET. There is no API key and no server-side search: download the index and filter it yourself, or download the SQLite database and query it.

## Data

- [index.json](${SITE}index.json): start here. One entry per link with its title, tags, total minutes, yield, source and the addresses of its other files.
- [all.json](${SITE}all.json): every recipe in full, in one file. Use it to search ingredients across the whole collection.
- [llms.sqlite](${SITE}llms.sqlite): the whole collection as one SQLite database (about ${Math.round(databaseSize / 1e6)} MB). Best when you can run SQL: see below.
- [index.md](${SITE}index.md): the index as a Markdown list.
- One recipe as JSON: ${SITE}{id}.json, for example [${example.title}](${SITE}${example.id}.json)
- One recipe as Markdown: ${SITE}{id}.md, for example [${example.title}](${SITE}${example.id}.md)

## What the fields mean

- \`content\` is \`recipe\` (${count(e => e.recipes.length > 0)} links), \`text\` (${count(e => !e.recipes.length && e.text.length > 0)} links: article text without separate ingredients), or \`link\` (${count(e => !e.recipes.length && !e.text.length)} links: only the original address is known).
- A link can hold several recipes, so \`recipes\` is a list. Time and yield are then on each recipe, not on the link.
- \`ingredients\` is the shopping list. \`ingredients[].text\` is the full line and is always present.
- \`stepIngredients: true\` (${count(e => e.structured)} links so far) means the recipe was rewritten so that each step lists its own \`ingredients\`, with an amount or \`from\` an earlier step. \`during\` names a step it can be done alongside, and \`minutes\` separates hands-on time from waiting, but only for times the source states, so it does not add up to a total: \`atLeast\` marks a minimum, \`per\` a time for one side or batch, and a wait of \"until ready\" has no stated time. \`equipment\` lists tools, and \`before\` is advice to read first. \`incomplete\` says what a damaged copy is missing; do not cook from it alone, and \`wholeRecipe\` is the id of a saved link that has all of it. \`noRecipe\` says why a link has no recipe. A row with \`or\` is a choice: every option is complete, and an option that is a list is used together.
- Those recipes also give each ingredient a \`food\` key, defined in [foods.json](${SITE}foods.json) with its aisle, allergens (\`contains\`), broader \`kind\` and whether it is a pantry \`staple\`. A food without \`contains\` has no allergen recorded, which does not mean it has none. Two lines with the same \`food\` are the same thing to buy. foods.json also lists the recipes that use each food.
- \`tags\` were chosen by hand. \`tried-and-true\` marks recipes cooked and liked. \`veg\` is vegetarian and \`gf\` is gluten free, but check the ingredients before relying on either for an allergy.
- In a recipe's \`instruction\` and other text, \`{8} wedges\` is a number that grows with the recipe and \`{=8} wedges\` one that does not. The Markdown and SQLite copies leave the braces out.
- \`totalMinutes\` includes waiting, such as marinating and chilling. If it is missing, the time is unknown.
- \`readerNotes\` are comments from the original site, and are other people's opinions.

## Asking with SQL

\`\`\`bash
curl -sO ${SITE}llms.sqlite
sqlite3 llms.sqlite .schema     # every table and column, with comments saying what it holds
\`\`\`

It holds everything in the JSON files, with the ingredients of each step and the shopping list as rows, and their weights in grams where known. The tables you will use most: \`links\`, \`tags\`, \`recipes\`, \`shopping_list\`, \`steps\`, \`step_ingredients\`, \`food_groups\`, \`allergens\`, \`reader_findings\` and \`search\` (full text). The reference tables used for the weights are there too, with where each figure comes from: \`foods\`, \`food_density\`, \`food_weights\` and \`units\`.

${EXAMPLES.map(([what, sql]) => `${what}:\n\n\`\`\`sql\n${sql}\n\`\`\``).join('\n\n')}

Rows of \`shopping_list\` that share a \`choice\` are alternatives, so the second query also drops a recipe where dairy is only one of the options. A food with no row in \`allergens\` has none recorded, which does not mean it has none.

## Tags

${[...tags].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} (${n})`).join(', ')}

## Links to give a person

- Browse by ingredient: ${SITE}ingredients.html
- A recipe page: ${SITE}{id}.html
- A filtered list: ${SITE}?q=salmon&tag=dinner&time=30 (\`q\` matches titles, tags and ingredients; repeat \`tag\` to require several; \`food=salmon&food=fresh-dill\` takes keys from foods.json; \`time\` is 30, 60 or 120 minutes; \`sort\` is \`quick\` or \`az\`)

## Making a shopping list

1. Pick recipes from index.json, then read each one's JSON file.
2. Multiply amounts by the servings needed over \`yield\`. Leave can and package sizes in \`text\` alone.
3. Add up lines with the same \`food\` when their units match, and keep them separate when they do not. Where there is no \`food\`, compare \`text\`.
4. Leave out water, and ask which staples are already in the kitchen.
`;
}

export function writeExports(entries: Entry[], out: string): void {
  const json = (name: string, value: unknown) => writeFileSync(`${out}/${name}`, JSON.stringify(value));
  const listed = entries.map(summary);
  json('index.json', { site: SITE, count: entries.length, recipes: listed });
  json('all.json', { site: SITE, count: entries.length, recipes: entries.map(e => ({ ...full(e), readerNotes: undefined, originalWording: undefined })) });
  writeFileSync(`${out}/index.md`, `# Basted Pocket\n\n${entries.map(e => `- [${e.title}](${SITE}${e.id}.md): ${[e.totalMinutes && formatMinutes(e.totalMinutes), e.source, e.tags.join(' ')].filter(Boolean).join('; ')}`).join('\n')}\n`);
  const usedBy = (key: string) => entries.filter(e => foods(e).some(f => lineage(f).includes(key))).map(e => e.id);
  json('foods.json', Object.fromEntries(Object.entries(FOODS).map(([key, food]) => [key, { ...food, recipes: usedBy(key) }])));
  for (const e of entries) {
    json(`${e.id}.json`, full(e));
    writeFileSync(`${out}/${e.id}.md`, markdown(e));
  }
  writeSqlite(entries, `${out}/llms.sqlite`, SITE);
  const guide = llmsTxt(entries, statSync(`${out}/llms.sqlite`).size);
  writeFileSync(`${out}/llms.txt`, guide);
  // Agents look for llms.txt at the top of a site, so the same file is there too.
  writeFileSync(`${out}/../llms.txt`, guide);
}
