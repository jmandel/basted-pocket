/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
/** Search, filter and sort for the recipe list. The cards are already in the page; this hides and reorders them. */

/** i: ingredient lines, each alone or with other names to search by. */
interface Row { id: string; t: string; g: string[]; i: Array<string | [string, string]>; s: string; m?: number }

const rows: Row[] = JSON.parse(document.getElementById('data')!.textContent!);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const search = $<HTMLInputElement>('q');
const time = $<HTMLSelectElement>('time');
const sort = $<HTMLSelectElement>('sort');
const count = $('count');
const none = $('none');
const clear = $('clear');
const grid = $('grid');
const chips = [...document.querySelectorAll<HTMLButtonElement>('.chip')];

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC');
const words = (s: string) => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const stem = (w: string) => (w.length > 3 ? w.replace(/(?:(?<=[oxs]|ch|sh)es|(?<!s)s)$/, '') : w);

const index = rows.map((row, order) => ({
  row, order,
  card: document.getElementById('c-' + row.id)!,
  title: words(row.t), tags: row.g.flatMap(words), source: words(row.s), lines: row.i.map(l => (typeof l === 'string' ? l : l[0])), ingredients: row.i.map(l => words(typeof l === 'string' ? l : l.join(' '))),
}));

const starts = (list: string[], term: string) => list.some(w => w.startsWith(term));

/** Higher is better; undefined means no match. `lines` are the ingredient lines that explain a match. */
function match(entry: (typeof index)[number], terms: string[]) {
  let score = 0;
  const lines: string[] = [];
  for (const term of terms) {
    const line = entry.ingredients.findIndex(words => starts(words, term));
    if (starts(entry.title, term)) score += 8;
    else if (starts(entry.tags, term)) score += 5;
    else if (line >= 0) { score += 3; if (!lines.includes(entry.lines[line]!)) lines.push(entry.lines[line]!); }
    else if (starts(entry.source, term)) score += 1;
    else return undefined;
  }
  return { score, lines };
}

function readUrl() {
  const p = new URLSearchParams(location.search);
  search.value = p.get('q') ?? '';
  time.value = p.get('time') ?? '';
  sort.value = p.get('sort') ?? '';
  const tags = p.getAll('tag');
  chips.forEach(c => c.setAttribute('aria-pressed', String(tags.includes(c.dataset.tag!))));
}

function update() {
  const terms = words(search.value).map(stem);
  const tags = chips.filter(c => c.getAttribute('aria-pressed') === 'true').map(c => c.dataset.tag!);
  const limit = Number(time.value) || Infinity;

  const found = index.flatMap(entry => {
    const inTime = limit === Infinity || (entry.row.m ?? Infinity) <= limit;
    const hit = inTime && tags.every(t => entry.row.g.includes(t)) ? match(entry, terms) : undefined;
    return hit ? [{ entry, ...hit }] : [];
  });
  found.sort((a, b) =>
    sort.value === 'quick' ? (a.entry.row.m ?? 1e9) - (b.entry.row.m ?? 1e9)
      : sort.value === 'az' ? a.entry.row.t.localeCompare(b.entry.row.t)
        : b.score - a.score || a.entry.order - b.entry.order);

  const shown = new Set(found.map(f => f.entry));
  for (const entry of index) entry.card.hidden = !shown.has(entry);
  for (const { entry, lines } of found) {
    const note = entry.card.querySelector<HTMLElement>('.match')!;
    const about = entry.card.querySelector<HTMLElement>('.about');
    note.hidden = !lines.length;
    note.textContent = lines.length ? 'Uses ' + lines.join('; ') : '';
    if (about) about.hidden = lines.length > 0;
  }
  grid.append(...found.map(f => f.entry.card));

  for (const chip of chips) {
    const n = found.filter(f => f.entry.row.g.includes(chip.dataset.tag!)).length;
    chip.querySelector('span')!.textContent = String(n);
    chip.hidden = n === 0 && chip.getAttribute('aria-pressed') !== 'true';
  }

  const filtered = !!(terms.length || tags.length || time.value);
  count.textContent = filtered ? `${found.length} of ${rows.length} recipes` : `${rows.length} recipes`;
  clear.hidden = !filtered;
  none.hidden = found.length > 0;

  const p = new URLSearchParams();
  if (search.value.trim()) p.set('q', search.value.trim());
  tags.forEach(t => p.append('tag', t));
  if (time.value) p.set('time', time.value);
  if (sort.value) p.set('sort', sort.value);
  const query = p.toString();
  history.replaceState(null, '', query ? '?' + query : location.pathname);
  sessionStorage.setItem('list', query);
}

const changed = () => { update(); if (scrollY > 0) scrollTo(0, 0); };
search.addEventListener('input', changed);
search.form!.addEventListener('submit', e => { e.preventDefault(); search.blur(); });
time.addEventListener('change', changed);
sort.addEventListener('change', changed);
chips.forEach(chip => chip.addEventListener('click', () => {
  chip.setAttribute('aria-pressed', String(chip.getAttribute('aria-pressed') !== 'true'));
  changed();
}));
clear.addEventListener('click', () => {
  search.value = '';
  time.value = '';
  chips.forEach(c => c.setAttribute('aria-pressed', 'false'));
  changed();
});
// A tag on a card adds that tag to the current filter.
grid.addEventListener('click', e => {
  const link = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[data-tag]');
  const chip = link && chips.find(c => c.dataset.tag === link.dataset.tag);
  if (!chip) return;
  e.preventDefault();
  chip.setAttribute('aria-pressed', 'true');
  changed();
});

readUrl();
if (location.search) update();
else sessionStorage.setItem('list', '');
