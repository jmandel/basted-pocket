/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { formatMinutes } from '../model.ts';
import { Header } from './Header.tsx';
import { Photo } from './Photo.tsx';
import { find, type Card, type Found } from './search.ts';
import { filtersFromUrl, filtersToUrl, useFilters, useLibrary, type Sort } from './store.ts';

const inBrowser = typeof window !== 'undefined';
/** Runs before the first paint in the browser, and not at all while building. */
export const useBeforePaint = inBrowser ? useLayoutEffect : () => {};

/** What the built page has: the first recipes, and enough about the rest to draw the filters. */
export interface HomeData { cards: Card[]; total: number; tags: Array<[string, number]> }

const PAGE = 24;

export function Home({ data }: { data: HomeData }) {
  const filters = useFilters();
  const { q, tags, foods, time, sort, set } = filters;
  const { all, hasLines, failed, load } = useLibrary();
  const [started, setStarted] = useState(false);
  useBeforePaint(() => { set(filtersFromUrl(location.search)); setStarted(true); }, []);
  useEffect(() => { void load(); }, []);
  useBeforePaint(() => {
    // The first run still has the defaults the page was built with.
    if (!started) return;
    const query = filtersToUrl(filters);
    history.replaceState(null, '', query ? `?${query}` : location.pathname);
    sessionStorage.setItem('list', query);
  }, [started, q, tags, foods, time, sort]);

  const cards = all?.cards ?? data.cards;
  const settled = useDeferredValue(filters);
  const { found, untimed } = useMemo(() => find(cards, settled), [cards, settled]);
  const filtered = !!(q.trim() || tags.length || foods.length || time);
  const counts = useMemo(() => (all ? count(found.map(f => f.card)) : new Map(data.tags)), [all, found]);
  const waiting = !all && (filtered || !!sort);
  // Titles can be searched already, but a dish that only uses the word would be missing.
  const partial = !waiting && !hasLines && !!q.trim();
  const [room, end] = useMoreRoom(settled);

  const change = (f: Parameters<typeof set>[0]) => { set(f); scrollTo(0, 0); };
  const toggleTag = (tag: string) => change({ tags: tags.includes(tag) ? tags.filter(t => t !== tag) : [...tags, tag] });
  const nameOf = (key: string) => all?.foods.find(f => f.key === key)?.name ?? key.replace(/-/g, ' ');

  return (
    <>
      <Header label="Search dishes and ingredients" here="recipes" value={q} onChange={value => change({ q: value })} />
      <OldSiteNote />
      <main className="wrap">
        <div className="tags" role="group" aria-label="Tags">
          {foods.map(k => <button key={k} className="chip" type="button" aria-pressed="true" onClick={() => change({ foods: foods.filter(f => f !== k) })}>uses {nameOf(k)}</button>)}
          {data.tags.map(([t]) => t).filter(t => counts.has(t) || tags.includes(t)).map(t => (
            <button key={t} className="chip" type="button" aria-pressed={tags.includes(t)} onClick={() => toggleTag(t)}>{t} <span>{counts.get(t) ?? 0}</span></button>
          ))}
        </div>
        <div className="bar">
          <div className="count">
            <output>{waiting ? (failed ? 'The recipes could not be loaded' : 'Loading recipes') : filtered ? `${found.length} of ${data.total} recipes` : `${data.total} recipes`}</output>
            {failed && <button className="plain" type="button" onClick={() => void load()}>Try again</button>}
            {partial && !failed && <span className="note">Still loading ingredients</span>}
            {filtered && <button className="plain" type="button" onClick={() => change({ q: '', tags: [], foods: [], time: 0, untimed: false })}>Clear filters</button>}
          </div>
          <label>Time <select value={time} onChange={e => change({ time: Number(e.target.value), untimed: false })}>
            <option value={0}>Any</option><option value={30}>30 min or less</option><option value={60}>1 hour or less</option><option value={120}>2 hours or less</option>
          </select></label>
          <label>Sort <select value={sort} onChange={e => change({ sort: e.target.value as Sort })}>
            <option value="">Newest</option><option value="quick">Quickest</option><option value="az">A to Z</option>
          </select></label>
        </div>
        {!waiting && untimed > 0 && (
          <p id="untimed">{untimed} more {untimed === 1 ? 'recipe matches but has' : 'recipes match but have'} no time saved. <button className="plain" type="button" onClick={() => set({ untimed: true })}>Show them</button></p>
        )}
        {!waiting && !partial && !found.length && <p className="none">No recipes match. Try fewer words, or clear the filters.</p>}
        {!waiting && <ul className="grid">{found.slice(0, room).map((f, n) => <RecipeCard key={f.card.id} {...f} photo={n < 2 || started} chosen={tags} onTag={toggleTag} />)}</ul>}
        {room < Math.max(found.length, all ? 0 : data.total) && <div ref={end} className="more" />}
        <noscript><p>These are the {data.cards.length} newest. <a href="index.md">See all {data.total} as a list.</a></p></noscript>
      </main>
    </>
  );
}

/** Shown until someone closes it, once for each browser. The page's first script hides it before anything is drawn. */
function OldSiteNote() {
  const close = () => {
    document.documentElement.classList.add('noted');
    try { localStorage.setItem('old-site-note', 'closed'); } catch { /* Private browsing: it is back next time. */ }
  };
  return (
    <aside className="old-site-note">
      <div className="wrap"><p>Basted Pocket has a new look. The old site is still at <a href="old/">/old</a>.</p><button className="plain" type="button" onClick={close}>Dismiss</button></div>
    </aside>
  );
}

/** Draws more of the list as its end comes near, so a slow phone never draws hundreds of cards at once. */
export function useMoreRoom(resetOn: unknown): [number, (el: HTMLElement | null) => void] {
  const [room, setRoom] = useState(PAGE);
  const watcher = useRef<IntersectionObserver>(undefined);
  useEffect(() => setRoom(PAGE), [resetOn]);
  return [room, el => {
    watcher.current?.disconnect();
    if (!el) return;
    watcher.current = new IntersectionObserver(seen => { if (seen.some(s => s.isIntersecting)) setRoom(n => n + PAGE); }, { rootMargin: '1500px' });
    watcher.current.observe(el);
  }];
}

function count(cards: Card[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const c of cards) for (const t of c.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  return counts;
}

/** Photos below the first two wait for the script, which would otherwise wait for them on a slow connection. */
export function RecipeCard({ card: c, uses, photo, chosen, onTag }: Found & { photo: boolean; chosen: string[]; onTag: (tag: string) => void }) {
  const tags = c.tags.filter(t => !chosen.includes(t));
  return (
    <li className="card">
      {c.image && (photo ? <Photo id={c.id} widths={c.image} sizes="(max-width: 48rem) calc(100vw - 2rem), 26rem" /> : <span className="photo" />)}
      <h2><a href={c.href}>{c.title}</a></h2>
      <p className="meta">{c.minutes ? <b>{formatMinutes(c.minutes)}</b> : null}<span>{c.source}</span></p>
      {uses.length > 0 ? <p className="match">Uses {uses.join('; ')}</p>
        : c.saved ? c.about && <p className="about">{c.about}</p>
          : <p className="about">{c.about ?? 'This page could not be saved.'} The link opens {c.source}.</p>}
      {tags.length > 0 && <p className="in">{tags.map(t => <a key={t} href={`./?tag=${encodeURIComponent(t)}`} onClick={e => { e.preventDefault(); onTag(t); }}>{t}</a>)}</p>}
    </li>
  );
}
