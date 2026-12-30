/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import { useDeferredValue, useLayoutEffect, useMemo, useRef } from 'react';
import { formatMinutes } from '../model.ts';
import { Header } from './Header.tsx';
import { find, type Card, type Found } from './search.ts';
import { filtersFromUrl, filtersToUrl, useFilters, type Sort } from './store.ts';

const inBrowser = typeof window !== 'undefined';
/** Runs before the first paint in the browser, and not at all while building. */
export const useBeforePaint = inBrowser ? useLayoutEffect : () => {};

export function Home({ cards }: { cards: Card[] }) {
  const filters = useFilters();
  const { q, tags, time, sort, set } = filters;
  const ready = useRef(false);
  useBeforePaint(() => { set(filtersFromUrl(location.search)); }, []);
  useBeforePaint(() => {
    // The first run still has the defaults the page was built with.
    if (!ready.current) { ready.current = true; return; }
    const query = filtersToUrl(filters);
    history.replaceState(null, '', query ? `?${query}` : location.pathname);
    sessionStorage.setItem('list', query);
  }, [q, tags, time, sort]);

  const settled = useDeferredValue(filters);
  const { found, untimed } = useMemo(() => find(cards, settled), [cards, settled]);
  const counts = useMemo(() => count(found.map(f => f.card)), [found]);
  const allTags = useMemo(() => [...count(cards)].sort((a, b) => b[1] - a[1]).map(([t]) => t), [cards]);
  const filtered = !!(q.trim() || tags.length || time);

  const change = (f: Parameters<typeof set>[0]) => { set(f); scrollTo(0, 0); };
  const toggleTag = (tag: string) => change({ tags: tags.includes(tag) ? tags.filter(t => t !== tag) : [...tags, tag] });

  return (
    <>
      <Header label="Search dishes and ingredients" value={q} onChange={value => change({ q: value })} />
      <main className="wrap">
        <div className="tags" role="group" aria-label="Tags">
          {allTags.filter(t => counts.has(t) || tags.includes(t)).map(t => (
            <button key={t} className="chip" type="button" aria-pressed={tags.includes(t)} onClick={() => toggleTag(t)}>{t} <span>{counts.get(t) ?? 0}</span></button>
          ))}
        </div>
        <div className="bar">
          <div className="count">
            <output>{filtered ? `${found.length} of ${cards.length} recipes` : `${cards.length} recipes`}</output>
            {filtered && <button className="plain" type="button" onClick={() => change({ q: '', tags: [], time: 0, untimed: false })}>Clear filters</button>}
          </div>
          <label>Time <select value={time} onChange={e => change({ time: Number(e.target.value), untimed: false })}>
            <option value={0}>Any</option><option value={30}>30 min or less</option><option value={60}>1 hour or less</option><option value={120}>2 hours or less</option>
          </select></label>
          <label>Sort <select value={sort} onChange={e => change({ sort: e.target.value as Sort })}>
            <option value="">Newest</option><option value="quick">Quickest</option><option value="az">A to Z</option>
          </select></label>
        </div>
        {untimed > 0 && (
          <p id="untimed">{untimed} more {untimed === 1 ? 'recipe matches but has' : 'recipes match but have'} no time saved. <button className="plain" type="button" onClick={() => set({ untimed: true })}>Show them</button></p>
        )}
        {!found.length && <p className="none">No recipes match. Try fewer words, or clear the filters.</p>}
        <ul className="grid">{found.map((f, n) => <RecipeCard key={f.card.id} {...f} first={n < 3} chosen={tags} onTag={toggleTag} />)}</ul>
      </main>
    </>
  );
}

function count(cards: Card[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const c of cards) for (const t of c.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  return counts;
}

function RecipeCard({ card: c, uses, first, chosen, onTag }: Found & { first: boolean; chosen: string[]; onTag: (tag: string) => void }) {
  const tags = c.tags.filter(t => !chosen.includes(t));
  return (
    <li className="card">
      {c.image && <img src={`img/${c.id}-card.webp`} alt="" width={640} height={427} loading={first ? undefined : 'lazy'} decoding="async" />}
      <h2><a href={c.href}>{c.title}</a></h2>
      <p className="meta">{c.minutes ? <b>{formatMinutes(c.minutes)}</b> : null}<span>{c.source}</span></p>
      {uses.length > 0 ? <p className="match">Uses {uses.join('; ')}</p>
        : c.saved ? c.about && <p className="about">{c.about}</p>
          : <p className="about">This page could not be saved. The link opens {c.source}.</p>}
      {tags.length > 0 && <p className="in">{tags.map(t => <a key={t} href={`./?tag=${encodeURIComponent(t)}`} onClick={e => { e.preventDefault(); onTag(t); }}>{t}</a>)}</p>}
    </li>
  );
}
