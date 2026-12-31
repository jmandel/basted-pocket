import { Database } from 'bun:sqlite';
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import './catalog.ts';
import { loadEntries, shoppingList } from './data.ts';
import { EXAMPLES } from './export.ts';
import { FOODS, lineage } from './foods.ts';
import { writeSqlite } from './sqlite.ts';

const folder = mkdtempSync(`${tmpdir()}/basted-`);
const entries = loadEntries();
writeSqlite(entries, `${folder}/llms.sqlite`, 'https://example.com/');
const db = new Database(`${folder}/llms.sqlite`, { readonly: true });
const one = (sql: string) => Object.values(db.query(sql).get() as object)[0];
afterAll(() => { db.close(); rmSync(folder, { recursive: true }); });

test('every link, recipe and step is in the database, and every reference leads somewhere', () => {
  const recipes = entries.flatMap(e => e.recipes);
  expect(one('SELECT count(*) FROM links')).toBe(entries.length);
  expect(one('SELECT count(*) FROM recipes')).toBe(recipes.length);
  expect(one('SELECT count(*) FROM steps')).toBe(recipes.flatMap(r => r.steps).length);
  expect(one("SELECT count(DISTINCT recipe || ' ' || n) FROM shopping_list")).toBeGreaterThanOrEqual(recipes.filter(r => !r.lines).flatMap(shoppingList).length);
  expect(db.query('PRAGMA foreign_key_check').all()).toEqual([]);
  expect(one('SELECT count(*) FROM step_ingredients WHERE food IS NULL AND made_in_n IS NULL')).toBe(0);
  expect(one('SELECT count(*) FROM step_ingredients i JOIN steps s USING (step) WHERE i.made_in_n >= s.n')).toBe(0);
});

test('search puts dishes named for the words first', () => {
  const first = db.query("SELECT title FROM search WHERE search MATCH 'crispy AND tofu' ORDER BY rank LIMIT 2").all() as Array<{ title: string }>;
  for (const { title } of first) expect(title).toMatch(/crispy.*tofu/i);
});

test('the reference tables hold the whole catalog', () => {
  expect(one('SELECT count(*) FROM foods')).toBe(Object.keys(FOODS).length);
  expect(one('SELECT count(DISTINCT food) FROM food_density')).toBe(Object.values(FOODS).filter(f => f.density).length);
  expect(one('SELECT count(*) FROM food_weights')).toBe(Object.values(FOODS).reduce((n, f) => n + Object.keys(f.weights ?? {}).length, 0));
  expect(one("SELECT grams FROM units WHERE unit = 'pound'")).toBe(453.592);
  expect(one("SELECT count(*) FROM foods WHERE weighed IS NULL AND food IN (SELECT food FROM food_density UNION SELECT food FROM food_weights)")).toBe(0);
});

test('the queries shown in llms.txt find something', () => {
  for (const [, sql] of EXAMPLES) expect(db.query(sql).all().length).toBeGreaterThan(0);
});

test('a kind of food has the allergens of the broader food, except where it is made without', () => {
  const without = new Set(['chickpea-fusilli', 'chickpea-orzo', 'gluten-free-pasta', 'gluten-free-spaghetti', 'red-lentil-noodles', 'soup-soy-sauce', 'tamari', 'vegan-yogurt']);
  const missing = Object.keys(FOODS).filter(k => !without.has(k) && lineage(k).some(up => (FOODS[up]!.contains ?? []).some(c => !FOODS[k]!.contains?.includes(c))));
  expect(missing).toEqual([]);
});
