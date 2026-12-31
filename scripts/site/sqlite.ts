/** The whole collection as one SQLite file, for agents and scripts that would rather ask than read. The comments in the schema are part of it: .schema shows them. */
import { Database } from 'bun:sqlite';
import { rmSync } from 'fs';
import { countPeople, eachBought, isChoice, isMade, shoppingList, type Bought, type Entry, type StepIngredient } from './data.ts';
import { UNITS } from './amount.ts';
import { findFood, FOODS, lineage } from './foods.ts';
import { plain, plainSentence, tidy } from './lines.ts';
import { CUP, grams } from './weights.ts';

const AMOUNT = `
  text TEXT NOT NULL,              -- the whole row as a person would read it
  choice INTEGER,                  -- rows of a recipe with the same number are alternatives; NULL when there is no choice
  option INTEGER,                  -- which alternative; rows of one choice with the same option are used together
  mix TEXT,                        -- 'all': qty is for all the options mixed together; 'any': for one of them or a mix
  qty TEXT,                        -- as written, such as '1 1/2 cups'; NULL when the source gives none
  also TEXT,                       -- the same amount said another way by the source
  item TEXT,                       -- what to buy
  note TEXT,                       -- preparation, or what it is for
  food TEXT REFERENCES foods(food),
  optional INTEGER NOT NULL,       -- 1 when it can be left out
  fixed INTEGER NOT NULL,          -- 1 when qty does not grow with the servings, such as oil for frying
  recipe_link TEXT,                -- another link that says how to make it
  unclear INTEGER NOT NULL,        -- 1 when the source does not say which form of the food it means
  grams_low REAL,                  -- weight of qty; low and high differ when qty is a range; NULL when unknown
  grams_high REAL,
  grams_from TEXT                  -- 'recipe': the source gives the weight; 'table': worked out from a usual density or size`;

const SCHEMA = `
CREATE TABLE links (               -- one row for each saved link, newest first by position
  link TEXT PRIMARY KEY,           -- the id used everywhere on the site: {link}.html, {link}.json, {link}.md
  position INTEGER NOT NULL,       -- 1 is the newest
  title TEXT NOT NULL,
  page TEXT,                       -- the page to give a person
  original TEXT NOT NULL,          -- where it was saved from
  source TEXT, author TEXT, description TEXT,
  content TEXT NOT NULL,           -- 'recipe'; 'text': an article without separate ingredients, see article_text; 'link': only the address is known
  total_minutes INTEGER,           -- includes waiting; NULL when unknown. For a link with several recipes, see recipes
  yield TEXT,
  incomplete TEXT,                 -- what the saved copy is missing; do not cook from it alone
  whole_recipe TEXT,               -- another link that has all of an incomplete one
  no_recipe TEXT,                  -- why there is no recipe
  written_from TEXT,               -- the page and date, when the recipe was read from somewhere other than the first saved copy
  video TEXT
);
CREATE TABLE tags (                -- chosen by hand; 'tried-and-true' means cooked and liked
  link TEXT NOT NULL REFERENCES links(link), tag TEXT NOT NULL, PRIMARY KEY (link, tag)
) WITHOUT ROWID;
CREATE TABLE recipes (             -- a link can hold several
  recipe INTEGER PRIMARY KEY, link TEXT NOT NULL REFERENCES links(link), name TEXT NOT NULL, yield TEXT, total_minutes INTEGER
);
CREATE TABLE steps (
  step INTEGER PRIMARY KEY, recipe INTEGER NOT NULL REFERENCES recipes(recipe),
  n INTEGER NOT NULL,              -- 1, 2, 3 within the recipe
  part TEXT,                       -- the component it belongs to, such as 'Sauce'
  title TEXT, instruction TEXT NOT NULL,
  optional INTEGER NOT NULL,       -- 1 when the whole step can be skipped
  makes TEXT,                      -- what it leaves for later steps, separated by '; '
  during_n INTEGER,                -- the earlier step it can be done alongside
  active_minutes INTEGER,          -- hands-on time, only where the source gives one, so steps do not add up to a total
  wait_minutes INTEGER,            -- time you can walk away
  wait_until TEXT,                 -- 'until ready' or 'overnight', when the source gives no number
  at_least INTEGER NOT NULL,       -- 1 when the time is a minimum
  per TEXT,                        -- what the time is for when it is not the whole step: 'side', 'batch'
  original TEXT                    -- the source's own wording
);
CREATE TABLE step_ingredients (    -- what each step uses
  step INTEGER NOT NULL REFERENCES steps(step), n INTEGER NOT NULL,
  made_in_n INTEGER,               -- set when it was made in an earlier step; then item is its name and food is NULL${AMOUNT}
);
CREATE TABLE shopping_list (       -- what each recipe needs, added up over its steps
  recipe INTEGER NOT NULL REFERENCES recipes(recipe), n INTEGER NOT NULL, part TEXT,${AMOUNT}
);
CREATE TABLE step_asides (         -- 'or': another way; 'repeat': work that goes round; 'careful': a danger or common mistake; 'know': good to know
  step INTEGER NOT NULL REFERENCES steps(step), kind TEXT NOT NULL, text TEXT NOT NULL
);
CREATE TABLE to_buy (              -- when one thing gives several rows of the shopping list: 2 limes for juice and zest
  recipe INTEGER NOT NULL REFERENCES recipes(recipe), text TEXT NOT NULL, qty TEXT NOT NULL, item TEXT NOT NULL, food TEXT REFERENCES foods(food),
  gives TEXT NOT NULL              -- the items it stands for, separated by '; '
);
CREATE TABLE original_ingredients (link TEXT NOT NULL REFERENCES links(link), recipe_name TEXT NOT NULL, n INTEGER NOT NULL, text TEXT NOT NULL); -- the ingredient lines as the source wrote them
CREATE TABLE equipment (
  recipe INTEGER NOT NULL REFERENCES recipes(recipe), item TEXT NOT NULL, qty TEXT, note TEXT,
  grows INTEGER NOT NULL           -- 1 when a larger batch needs more of them, such as cake pans
);
CREATE TABLE advice (              -- 'before': read first; 'after': storing, making ahead, what to expect
  recipe INTEGER NOT NULL REFERENCES recipes(recipe), kind TEXT NOT NULL, title TEXT, text TEXT NOT NULL
);
CREATE TABLE reader_findings (     -- what people who commented found, in our words, with how many of them say so
  recipe INTEGER NOT NULL REFERENCES recipes(recipe), says TEXT NOT NULL,
  tried INTEGER NOT NULL,          -- people who did it
  mentioned INTEGER NOT NULL,      -- people who only suggested or asked about it
  disagree INTEGER NOT NULL        -- people who did it and disagree
);
CREATE TABLE comments (link TEXT NOT NULL REFERENCES links(link), n INTEGER NOT NULL, author TEXT, text TEXT NOT NULL); -- from the original page: other people's opinions
CREATE TABLE corrections (link TEXT NOT NULL REFERENCES links(link), text TEXT NOT NULL); -- what was wrong on the page, and what was done about it
CREATE TABLE article_text (link TEXT NOT NULL REFERENCES links(link), n INTEGER NOT NULL, text TEXT NOT NULL);
CREATE TABLE foods (
  food TEXT PRIMARY KEY, name TEXT NOT NULL, aisle TEXT,
  staple INTEGER NOT NULL,         -- 1 for what most kitchens have
  kind TEXT,                       -- the broader food it is a variety of
  form_of TEXT, form TEXT,         -- the food it is a form or part of, and which: 'dried', 'zest'
  weighed TEXT                     -- where its rows in food_density and food_weights come from
);
CREATE TABLE food_forms (          -- what a plain name can mean; there is no usual one: thyme is fresh-thyme or dried-thyme
  food TEXT NOT NULL REFERENCES foods(food), can_be TEXT NOT NULL REFERENCES foods(food), PRIMARY KEY (food, can_be)
) WITHOUT ROWID;
CREATE TABLE food_density (        -- to weigh a volume: grams = milliliters * grams_per_ml
  food TEXT NOT NULL REFERENCES foods(food),
  cut TEXT NOT NULL,               -- 'chopped', 'sliced', 'packed'; '' when it makes no difference
  usual INTEGER NOT NULL,          -- 1 for the one to use when the recipe does not say
  grams_per_ml REAL NOT NULL, grams_per_cup REAL NOT NULL, PRIMARY KEY (food, cut)
) WITHOUT ROWID;
CREATE TABLE food_weights (        -- to weigh a count: one large onion, one clove, one bunch
  food TEXT NOT NULL REFERENCES foods(food), one TEXT NOT NULL, usual INTEGER NOT NULL, grams REAL NOT NULL, PRIMARY KEY (food, one)
) WITHOUT ROWID;
CREATE TABLE units (               -- a unit with neither is a count or a container, such as 'clove' or 'can'
  unit TEXT PRIMARY KEY, plural TEXT NOT NULL, other_names TEXT, milliliters REAL, grams REAL
);
CREATE TABLE food_groups (         -- every food with itself and everything broader, so one join finds all mushrooms
  food TEXT NOT NULL REFERENCES foods(food), in_group TEXT NOT NULL REFERENCES foods(food), PRIMARY KEY (in_group, food)
) WITHOUT ROWID;
CREATE TABLE food_names (name TEXT NOT NULL, food TEXT NOT NULL REFERENCES foods(food)); -- other names, such as 'green onion' for scallion
CREATE TABLE allergens (           -- a food that is not here has none recorded, which does not mean it has none
  food TEXT NOT NULL REFERENCES foods(food), allergen TEXT NOT NULL, PRIMARY KEY (food, allergen)
) WITHOUT ROWID;
CREATE VIRTUAL TABLE search USING fts5( -- full text, one row for each link; word endings and accents do not matter
  link UNINDEXED, title, ingredients, steps, advice, tokenize = "porter unicode61 remove_diacritics 2"
);
`;

const INDEXES = `
CREATE INDEX recipes_link ON recipes(link);
CREATE INDEX steps_recipe ON steps(recipe, n);
CREATE INDEX step_ingredients_step ON step_ingredients(step);
CREATE INDEX step_ingredients_food ON step_ingredients(food);
CREATE INDEX shopping_list_recipe ON shopping_list(recipe);
CREATE INDEX shopping_list_food ON shopping_list(food);
CREATE INDEX tags_tag ON tags(tag);
CREATE INDEX food_groups_food ON food_groups(food);
CREATE INDEX food_names_name ON food_names(name);
`;

type Value = string | number | null;

export function writeSqlite(entries: Entry[], file: string, site: string): void {
  rmSync(file, { force: true });
  const db = new Database(file, { create: true });
  db.run('PRAGMA journal_mode = OFF');
  db.run(SCHEMA);
  const add = (table: string, row: Record<string, unknown>) => {
    const names = Object.keys(row);
    db.query(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`)
      .run(...names.map((n): Value => { const v = row[n]; return v === undefined || v === '' ? null : typeof v === 'boolean' ? Number(v) : v as Value; }));
  };
  const also = (a?: string | string[]) => (a ? [a].flat().map(tidy).join(', or ') : undefined);

  const bought = (b: Bought) => {
    const weight = grams(b);
    return {
      fixed: !!b.fixed, recipe_link: b.recipe, unclear: !!b.unclear,
      qty: b.qty, also: also(b.also), item: b.item, note: b.note, food: findFood(b.item), optional: !!b.optional,
      grams_low: weight && Math.round(weight.low * 10) / 10, grams_high: weight && Math.round(weight.high * 10) / 10, grams_from: weight?.from,
    };
  };
  /** The rows for one line: one, or one for each food of each option. */
  const rows = (i: Exclude<StepIngredient, { from: string }>, choice: () => number) => {
    if (!isChoice(i)) return [{ text: plain(i), ...bought(i) }];
    const number = choice();
    return i.or.flatMap((option, k) => [option].flat().map(b => {
      const row = bought(b);
      return { text: plain(b), choice: number, option: k + 1, mix: i.mix, ...row, also: row.also ?? also(i.also), note: [b.note, i.note].filter(Boolean).join(', '), optional: !!(b.optional || i.optional) };
    }));
  };

  db.transaction(() => {
    for (const [food, f] of Object.entries(FOODS)) add('foods', { food, name: f.name, aisle: f.aisle === 'none' ? null : f.aisle, staple: !!f.staple, kind: f.kind, form_of: f.of, form: f.form ?? f.part, weighed: f.weighed });
    for (const [food, f] of Object.entries(FOODS)) {
      for (const group of new Set([food, ...lineage(food)])) add('food_groups', { food, in_group: group });
      for (const name of new Set([f.name, f.plural, ...(f.aka ?? [])].filter(n => n !== undefined))) add('food_names', { name, food });
      for (const allergen of f.contains ?? []) add('allergens', { food, allergen });
      for (const form of f.choose ?? []) add('food_forms', { food, can_be: form });
      const densities = typeof f.density === 'number' ? { '': f.density } : f.density ?? {};
      Object.entries(densities).forEach(([cut, d], n) => db.query('INSERT INTO food_density VALUES (?, ?, ?, ?, ?)').run(food, cut, Number(!n), d, Math.round(d * CUP)));
      Object.entries(f.weights ?? {}).forEach(([size, g], n) => add('food_weights', { food, one: size, usual: !n, grams: g }));
    }

    for (const u of UNITS) add('units', { unit: u.one, plural: u.many, other_names: u.aka?.join(', '), milliliters: u.ml, grams: u.g });

    let recipe = 0;
    let step = 0;
    entries.forEach((e, at) => {
      add('links', {
        link: e.id, position: at + 1, title: e.title, page: e.saved ? `${site}${e.id}.html` : null, original: e.url, source: e.source, author: e.author, description: e.description,
        content: e.recipes.length ? 'recipe' : e.text.length ? 'text' : 'link', total_minutes: e.totalMinutes, yield: e.yield, incomplete: e.incomplete, whole_recipe: e.full, no_recipe: e.held, written_from: e.basis, video: e.video,
      });
      for (const tag of new Set(e.tags)) add('tags', { link: e.id, tag });
      e.notes.forEach((c, n) => add('comments', { link: e.id, n: n + 1, author: c.author, text: c.text }));
      for (const text of e.corrections) add('corrections', { link: e.id, text });
      e.text.forEach((text, n) => add('article_text', { link: e.id, n: n + 1, text }));

      if (e.structured) for (const r of e.scraped) r.lines?.forEach((l, n) => add('original_ingredients', { link: e.id, recipe_name: r.name, n: n + 1, text: l.item }));

      const found = { ingredients: [] as string[], steps: [...e.text], advice: [] as string[] };
      for (const r of e.recipes) {
        recipe++;
        let choices = 0;
        add('recipes', { recipe, link: e.id, name: r.name, yield: r.yield, total_minutes: r.totalMinutes });
        for (const t of r.equipment ?? []) add('equipment', { recipe, item: t.item, qty: t.qty, note: t.note, grows: !!t.grows });
        for (const b of r.buy ?? []) add('to_buy', { recipe, text: plainSentence(plain({ qty: b.qty, also: b.also, item: b.item, note: b.note })), qty: b.qty, item: b.item, food: findFood(b.item), gives: b.gives.join('; ') });
        for (const [kind, list] of [['before', r.before], ['after', r.notes]] as const) {
          for (const a of list ?? []) { add('advice', { recipe, kind, title: a.title, text: plainSentence(a.text) }); found.advice.push(plainSentence(a.text)); }
        }
        for (const f of r.readers ?? []) {
          const [tried, mentioned, disagree] = countPeople(f, e.notes);
          add('reader_findings', { recipe, says: f.says, tried, mentioned, disagree });
        }

        let n = 0;
        // A page that was only scraped has lines of text, not foods and amounts.
        for (const l of r.lines ?? []) { add('shopping_list', { recipe, n: ++n, text: l.item, optional: false, fixed: false, unclear: false }); found.ingredients.push(l.item); }
        if (!r.lines) {
          for (const i of shoppingList(r)) for (const row of rows(i, () => ++choices)) add('shopping_list', { recipe, n: ++n, part: i.part, ...row });
          found.ingredients.push(...shoppingList(r).flatMap(eachBought).flatMap(b => { const f = FOODS[findFood(b.item) ?? '']; return [b.item, ...(f?.aka ?? [])]; }));
        }

        const place = (test: (s: typeof r.steps[number]) => boolean) => { const k = r.steps.findIndex(test); return k < 0 ? undefined : k + 1; };
        choices = 0;
        r.steps.forEach((s, k) => {
          step++;
          const { active, wait, atLeast, per } = s.minutes ?? {};
          const instruction = plainSentence(s.instruction);
          add('steps', {
            step, recipe, n: k + 1, part: s.part, title: s.title && plainSentence(s.title), instruction, optional: !!s.optional, makes: [s.makes ?? []].flat().join('; '), during_n: s.during && place(x => x.id === s.during),
            active_minutes: active, wait_minutes: typeof wait === 'number' ? wait : null, wait_until: typeof wait === 'string' ? wait : null, at_least: !!atLeast, per,
            original: s.source?.map(x => e.original.get(x)).filter(Boolean).join(' '),
          });
          found.steps.push(instruction);
          for (const a of s.asides ?? []) { add('step_asides', { step, kind: a.kind, text: plainSentence(a.text) }); found.steps.push(plainSentence(a.text)); }
          let row = 0;
          for (const i of s.ingredients ?? []) {
            if (isMade(i)) {
              add('step_ingredients', {
                step, n: ++row, made_in_n: place(x => [x.makes ?? []].flat().includes(i.from)), text: [i.qty, i.from].filter(Boolean).join(' ') + (i.note ? `, ${i.note}` : ''),
                qty: i.qty, also: also(i.also), item: i.from, note: i.note, optional: !!i.optional, fixed: false, unclear: false,
              });
            } else for (const x of rows(i, () => ++choices)) add('step_ingredients', { step, n: ++row, ...x });
          }
        });
      }
      add('search', { link: e.id, title: e.title, ingredients: found.ingredients.join('\n'), steps: found.steps.join('\n'), advice: found.advice.join('\n') });
    });
  })();
  db.run(INDEXES);
  // A word in the title counts most, then the ingredients, so ORDER BY rank puts tofu dishes before dishes that mention tofu.
  db.run("INSERT INTO search(search, rank) VALUES ('rank', 'bm25(0, 40, 2, 1, 1)')");
  db.run("INSERT INTO search(search) VALUES ('optimize')");
  db.run('ANALYZE');
  db.run('VACUUM');
  db.close();
}
