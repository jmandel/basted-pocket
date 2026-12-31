/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import { useEffect, useMemo, useState } from 'react';
import { Header } from './Header.tsx';
import { RecipeCard, useBeforePaint, useMoreRoom } from './Home.tsx';
import { findFoods, type FoodRow } from './search.ts';
import { filtersFromUrl, filtersToUrl, useFilters, useLibrary } from './store.ts';

export interface AisleData { name: string; rows: Array<FoodRow & { count: number }>; more: number }
/** The built page shows the most used foods of each aisle. */
export interface IngredientsData { aisles: AisleData[]; total: number }

const SHOWN = 12;
/** Other ingredients offered above the recipes. */
const OTHERS = 14;

/** Every food by aisle with the number of recipes that use it. Choosing some shows those recipes. */
export function Ingredients({ data }: { data: IngredientsData }) {
  const { foods: chosen, set } = useFilters();
  const { all, load } = useLibrary();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string[]>([]);
  const [everything, setEverything] = useState(false);
  const [room, end] = useMoreRoom(chosen);
  useBeforePaint(() => { set(filtersFromUrl(location.search)); }, []);
  useEffect(() => { void load(); }, []);

  const recipes = useMemo(() => all?.cards.filter(c => chosen.every(k => c.foods.includes(k))), [all, chosen]);
  const aisles = useMemo(() => {
    if (!all || !recipes) return data.aisles;
    const counts = new Map<string, number>();
    for (const c of recipes) for (const k of c.foods) counts.set(k, (counts.get(k) ?? 0) + 1);
    // A food all of them use would narrow nothing.
    if (chosen.length && !q) for (const [k, n] of counts) if (n === recipes.length) counts.delete(k);
    // Each food appears once, under its broadest name. Its kinds show once it is chosen, or when searching.
    const listed = findFoods(all.foods, q).filter(f => !chosen.includes(f.key) && (q || !f.under));
    return byAisle(listed, counts, a => (q || open.includes(a) ? Infinity : SHOWN));
  }, [all, recipes, chosen, q, open]);
  // The most used first. What is in every kitchen narrows little, so it is left to the full list.
  const others = useMemo(() => {
    if (!all || !recipes || !chosen.length || recipes.length < 2) return [];
    return all.foods.filter(f => !f.under && !f.staple && !chosen.includes(f.key))
      .map(f => ({ ...f, count: recipes.filter(c => c.foods.includes(f.key)).length }))
      .filter(f => f.count && f.count < recipes.length).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [all, recipes, chosen]);
  const kinds = useMemo(() => (all && recipes ? all.foods.filter(f => f.under && chosen.includes(f.under) && !chosen.includes(f.key))
    .map(f => ({ ...f, count: recipes.filter(c => c.foods.includes(f.key)).length })).filter(f => f.count).sort((a, b) => b.count - a.count) : []), [all, recipes, chosen]);
  const most = Math.max(1, ...aisles.flatMap(a => a.rows.map(r => r.count)));
  const nameOf = (key: string) => all?.foods.find(f => f.key === key)?.name ?? key.replace(/-/g, ' ');
  const choose = (foods: string[]) => {
    set({ foods });
    setQ('');
    setEverything(false);
    const query = new URLSearchParams(foods.map(f => ['food', f])).toString();
    scrollTo(0, 0);
    history.replaceState(null, '', query ? `?${query}` : location.pathname);
  };

  const list = aisles.map(a => (
    <section key={a.name}>
      <h2>{a.name}</h2>
      <ul>{a.rows.map(r => (
        <li key={r.key}><button type="button" className="food-row" onClick={() => choose([...chosen, r.key])}>
          <span>{r.name}</span><span className="bar-track"><span style={{ width: `${(r.count / most) * 100}%` }} /></span><span className="n">{r.count}</span>
        </button></li>
      ))}</ul>
      {a.more > 0 && <button className="plain" type="button" onClick={() => setOpen([...open, a.name])}>Show {a.more} more</button>}
    </section>
  ));

  return (
    <>
      <Header label="Search ingredients" here="ingredients" value={q} onChange={setQ} />
      <main className="wrap pantry">
        {chosen.length > 0 ? (
          <div className="chosen">
            <div className="tags">{chosen.map(k => <button key={k} className="chip" type="button" aria-pressed="true" onClick={() => choose(chosen.filter(f => f !== k))}>{nameOf(k)}</button>)}</div>
            <p className="count"><output>{recipes ? (recipes.length === 1 ? '1 recipe' : `${recipes.length} recipes`) : 'Loading recipes'}</output></p>
            {kinds.length > 0 && <p>Only {kinds.map((k, n) => <span key={k.key}>{n > 0 && ', '}<button className="plain" type="button" onClick={() => choose([...chosen.filter(c => c !== k.under), k.key])}>{k.name}</button> ({k.count})</span>)}</p>}
          </div>
        ) : <p className="intro">Choose what you have or want to use. The number is how many recipes use it.</p>}
        {(!chosen.length || q || everything) && list}
        {chosen.length > 0 && !q && !everything && others.length > 0 && (
          <div className="tags" role="group" aria-label="Narrow down by another ingredient">
            {others.slice(0, OTHERS).map(f => <button key={f.key} className="chip" type="button" onClick={() => choose([...chosen, f.key])}>{f.name} <span>{f.count}</span></button>)}
            {others.length > OTHERS && <button className="plain" type="button" onClick={() => setEverything(true)}>All {others.length}</button>}
          </div>
        )}
        {all && !aisles.length && (q || !chosen.length) && <p className="none">No ingredient matches.</p>}
        {chosen.length > 0 && !q && recipes && <ul className="grid">{recipes.slice(0, room).map(c => (
          <RecipeCard key={c.id} card={c} uses={[]} photo chosen={[]} onTag={tag => { location.href = `./?${filtersToUrl({ q: '', tags: [tag], foods: chosen, time: 0, sort: '' })}`; }} />
        ))}</ul>}
        {chosen.length > 0 && !q && recipes && room < recipes.length && <div ref={end} className="more" />}
      </main>
    </>
  );
}

const ORDER = ['Produce', 'Meat and fish', 'Dairy and eggs', 'Canned and dry', 'International', 'Baking', 'Spices', 'Oils and vinegars', 'Frozen', 'Drinks', 'Usually in the kitchen'];

export function byAisle(foods: FoodRow[], counts: Map<string, number>, limit: (aisle: string) => number): AisleData[] {
  const aisles = new Map<string, Array<FoodRow & { count: number }>>();
  for (const f of foods) {
    const count = counts.get(f.key);
    if (!count) continue;
    const name = f.staple ? 'Usually in the kitchen' : f.aisle === 'none' ? 'Other' : f.aisle[0]!.toUpperCase() + f.aisle.slice(1);
    aisles.set(name, [...(aisles.get(name) ?? []), { ...f, count }]);
  }
  const place = (name: string) => (ORDER.indexOf(name) + 99) % 99;
  return [...aisles].sort((a, b) => place(a[0]) - place(b[0])).map(([name, rows]) => {
    rows.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    return { name, rows: rows.slice(0, limit(name)), more: Math.max(0, rows.length - limit(name)) };
  });
}
