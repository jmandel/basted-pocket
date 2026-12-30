/// <reference lib="dom" />
/** What a reader has chosen. Pages are built with the defaults; saved choices are read once the page is running. */
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

export interface Prefs {
  units: 'written' | 'grams';
  wording: 'ours' | 'theirs';
  set: (p: Partial<Pick<Prefs, 'units' | 'wording'>>) => void;
}
/** Preferences hold for every recipe. */
export const usePrefs = create<Prefs>()(persist(set => ({ units: 'written', wording: 'ours', set }), {
  name: 'prefs', skipHydration: true, partialize: ({ units, wording }) => ({ units, wording }),
}));

/** Kept for a day, so a reload while cooking changes nothing but the next time starts clean. */
const forADay: StateStorage = {
  getItem: name => {
    const saved = JSON.parse(localStorage.getItem(name) ?? 'null') as { at: number; value: string } | null;
    return saved && Date.now() - saved.at < 864e5 ? saved.value : null;
  },
  setItem: (name, value) => localStorage.setItem(name, JSON.stringify({ at: Date.now(), value })),
  removeItem: name => localStorage.removeItem(name),
};

export interface Cooking {
  /** By recipe, for pages with several. */
  scale: Record<number, number>;
  ticks: string[];
  /** Reader findings in use, as "recipe.finding". */
  applied: string[];
  setScale: (recipe: number, factor: number) => void;
  toggle: (list: 'ticks' | 'applied', name: string) => void;
}
export const createCooking = (id: string) => create<Cooking>()(persist(set => ({
  scale: {}, ticks: [], applied: [],
  setScale: (recipe, factor) => set(s => ({ scale: { ...s.scale, [recipe]: factor } })),
  toggle: (list, name) => set(s => ({ [list]: s[list].includes(name) ? s[list].filter(x => x !== name) : [...s[list], name] })),
}), {
  name: `cooking-${id}`, skipHydration: true, storage: createJSONStorage(() => forADay),
  partialize: ({ scale, ticks, applied }) => ({ scale, ticks, applied }),
}));

export type Sort = '' | 'quick' | 'az';
export interface Filters {
  q: string;
  tags: string[];
  /** Minutes at most, or 0 for any. */
  time: number;
  sort: Sort;
  /** Whether recipes with no saved time show when a time is chosen. */
  untimed: boolean;
  set: (f: Partial<Omit<Filters, 'set'>>) => void;
}
export const useFilters = create<Filters>()(set => ({ q: '', tags: [], time: 0, sort: '', untimed: false, set }));

export function filtersFromUrl(search: string): Partial<Filters> {
  const p = new URLSearchParams(search);
  const sort = p.get('sort');
  return { q: p.get('q') ?? '', tags: p.getAll('tag'), time: Number(p.get('time')) || 0, sort: sort === 'quick' || sort === 'az' ? sort : '' };
}
export function filtersToUrl({ q, tags, time, sort }: Filters): string {
  const p = new URLSearchParams();
  if (q.trim()) p.set('q', q.trim());
  tags.forEach(t => p.append('tag', t));
  if (time) p.set('time', String(time));
  if (sort) p.set('sort', sort);
  return p.toString();
}
