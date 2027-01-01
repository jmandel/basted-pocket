/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import type { ExploreData, Flow } from './build.ts';

const data = JSON.parse(document.getElementById('data')!.textContent!) as ExploreData;
const $ = <T extends HTMLElement>(find: string) => document.querySelector<T>(find)!;
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => { const e = document.createElement(tag); if (className) e.className = className; if (text) e.textContent = text; return e; };
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

// The map
{
  const sheet = $('#map .sheet');
  const close = $('#map .close-up');
  const side = Number(getComputedStyle(sheet).getPropertyValue('--side'));
  const { columns, rows, tiles, places } = data.map;
  const at = new Map(tiles.map(t => [`${t.x},${t.y}`, t]));
  const all = tiles.map(t => {
    const s = make('span', 'tile');
    s.style.cssText = `--x:${t.x};--y:${t.y};--i:${t.n % side};--j:${Math.floor(t.n / side)}`;
    return s;
  });
  const square = make('span', 'square');
  sheet.append(...all, ...places.map(p => { const s = make('span', 'place', p.name); s.style.cssText = `--x:${Math.min(Math.max(p.x, 1.2), columns - 2.2)};--y:${p.y}`; return s; }), square);

  let [x, y] = [-1, -1];
  // Nine neighbors where there is room beside the map, and three on a phone, where they stay at the bottom of the screen.
  const roomy = matchMedia('(min-width: 70rem)');
  const reach = () => (roomy.matches ? 1 : 0);
  /** Marks some neighbors and shows them large, placed as they are on the map. */
  const show = (nx: number, ny: number) => {
    nx = Math.min(Math.max(nx, 1), columns - 2);
    ny = Math.min(Math.max(ny, reach()), rows - 1 - reach());
    if (nx === x && ny === y) return;
    [x, y] = [nx, ny];
    square.style.cssText = `--x:${x - 1};--y:${y - reach()};--tall:${1 + 2 * reach()}`;
    close.replaceChildren(...[-1, 0, 1].filter(dy => Math.abs(dy) <= reach()).flatMap(dy => [-1, 0, 1].map(dx => {
      const t = at.get(`${x + dx},${y + dy}`);
      if (!t) return make('span');
      const a = make('a');
      a.href = `${t.id}.html`;
      const photo = make('img');
      photo.alt = '';
      photo.src = `img/${t.id}-small.avif`;
      a.append(photo, make('span', '', t.title));
      return a;
    })));
  };
  const point = (e: PointerEvent) => { const r = sheet.getBoundingClientRect(); show(Math.floor(((e.clientX - r.left) / r.width) * columns), Math.floor(((e.clientY - r.top) / r.height) * rows)); };
  sheet.onclick = e => point(e as PointerEvent);
  // Sliding sideways moves the square. Up and down still scrolls the page.
  sheet.onpointermove = e => { if (e.pointerType === 'mouse' ? e.buttons : true) point(e); };
  sheet.onkeydown = e => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (step) { e.preventDefault(); show(x + step[0]!, y + step[1]!); }
  };
  const start = places.find(p => p.name === 'Noodles') ?? places[0] ?? { x: 8, y: 8 };
  show(start.x, start.y);
  roomy.onchange = () => { const [a, b] = [x, y]; [x, y] = [-1, -1]; show(a, b); };

  const chips = $('#map .tags');
  let lit = '';
  for (const tag of ['dessert', 'soup', 'noodles', 'fish', 'asian', 'veg', 'brunch', 'tried-and-true']) {
    const b = make('button', 'chip', tag);
    b.type = 'button';
    b.ariaPressed = 'false';
    b.onclick = () => {
      lit = lit === tag ? '' : tag;
      chips.querySelectorAll('button').forEach(c => { c.ariaPressed = String(c.textContent === lit); });
      sheet.classList.toggle('dimmed', !!lit);
      tiles.forEach((t, n) => all[n]!.classList.toggle('lit', !!lit && t.tags.includes(lit)));
    };
    chips.append(b);
  }
}

// How a dish comes together
{
  const ROW = 64;
  const LANE = 26;
  const NS = 'http://www.w3.org/2000/svg';
  let watch: ResizeObserver | undefined;
  const draw = (f: Flow) => {
    const last = f.steps.map((_, n) => Math.max(n, ...f.steps.flatMap((s, k) => (s.from.includes(n) ? [k] : []))));
    // Each step takes over the line of something it uses up, or starts one.
    const lane: number[] = [];
    const busy: number[] = [];
    f.steps.forEach((s, n) => {
      const ended = s.from.filter(k => last[k] === n).map(k => lane[k]!).sort((a, b) => a - b);
      let at = ended[0] ?? busy.findIndex(b => b === undefined || b < n);
      if (at < 0) at = busy.length;
      lane[n] = at;
      for (const l of ended) busy[l] = n - 1;
      busy[at] = last[n]!;
    });
    const width = Math.max(...lane) * LANE + 30;
    const svg = document.createElementNS(NS, 'svg');
    const put = (tag: string, at: Record<string, string | number>) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) e.setAttribute(k, String(v)); svg.append(e); return e; };
    const X = (l: number) => 15 + l * LANE;
    const list = make('ol');
    const rows = f.steps.map((s, n) => {
      const li = make('li');
      const time = [s.active && `${s.active} min`, typeof s.wait === 'number' ? `${s.wait >= 120 ? `${Math.round(s.wait / 6) / 10} hr` : `${s.wait} min`} wait` : s.wait && (s.wait === 'overnight' ? 'overnight' : 'until ready')].filter(Boolean).join(', ');
      li.append(make('b', '', s.title), make('span', '', s.uses.join(', ')), make('i', '', time));
      if (s.optional) li.classList.add('optional');
      list.append(li);
      return li;
    });
    const box = $('#flow .lines');
    box.style.setProperty('--lanes', `${width}px`);
    box.replaceChildren(svg, list);
    const lines = () => {
      svg.replaceChildren();
      const mid = rows.map(r => r.offsetTop + 15);
      svg.setAttribute('width', String(width));
      svg.setAttribute('height', String(list.offsetHeight));
      f.steps.forEach((s, n) => {
        for (const k of s.from) {
          const [x1, y1, x2, y2] = [X(lane[k]!), mid[k]!, X(lane[n]!), mid[n]!];
          const turn = Math.max(y1, y2 - ROW * 0.8);
          put('path', { d: x1 === x2 ? `M${x1} ${y1}V${y2}` : `M${x1} ${y1}V${turn}C${x1} ${(turn + y2) / 2} ${x2} ${(turn + y2) / 2} ${x2} ${y2}`, class: 'line' });
        }
      });
      f.steps.forEach((s, n) => put('circle', { cx: X(lane[n]!), cy: mid[n]!, r: n === f.steps.length - 1 ? 9 : 6.5, class: s.wait && !s.active ? 'stop open' : 'stop' }));
    };
    // The rows move when the typeface arrives or the phone is turned.
    watch?.disconnect();
    watch = new ResizeObserver(lines);
    rows.forEach(r => watch!.observe(r));
    lines();
    if (!calm) svg.animate([{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: 700, easing: 'ease-out' });
  };
  const input = $<HTMLInputElement>('#flow input');
  const list = $('#dishes');
  const fold = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const names = data.flows.map(f => fold(f.title));
  const pick = (f: Flow) => {
    input.value = '';
    close();
    draw(f);
    const head = make('h3', '', f.title);
    const a = make('a', '', 'Open the recipe');
    a.href = `${f.id}.html`;
    $('#flow .dish').replaceChildren(head, a);
  };
  const close = () => { list.replaceChildren(); list.hidden = true; input.ariaExpanded = 'false'; };
  const marked = () => list.querySelector<HTMLElement>('[aria-selected=true]');
  const mark = (row?: Element | null) => { marked()?.setAttribute('aria-selected', 'false'); row?.setAttribute('aria-selected', 'true'); row?.scrollIntoView({ block: 'nearest' }); input.setAttribute('aria-activedescendant', row?.id ?? ''); };
  input.oninput = () => {
    const words = fold(input.value).split(/\s+/).filter(Boolean);
    if (!words.length) return close();
    // Names where a word begins with what was typed come before names that only contain it.
    const found = data.flows.flatMap((f, n) => (words.every(w => names[n]!.includes(w)) ? [{ f, starts: words.every(w => new RegExp(`(^|[^\\p{L}])${w.replace(/[^\p{L}\p{N}]/gu, '\\$&')}`, 'u').test(names[n]!)) }] : []))
      .sort((x, y) => Number(y.starts) - Number(x.starts)).slice(0, 8);
    list.replaceChildren(...(found.length ? found.map(({ f }, n) => {
      const row = make('li', '', f.title);
      row.role = 'option';
      row.id = `dish-${n}`;
      row.ariaSelected = 'false';
      // Before the box loses focus, which closes the list.
      row.onpointerdown = e => e.preventDefault();
      row.onclick = () => { pick(f); input.blur(); };
      return row;
    }) : [make('li', 'none-found', 'No recipe has that in its name.')]));
    list.hidden = false;
    input.ariaExpanded = 'true';
    if (found.length) mark(list.firstElementChild);
  };
  input.onkeydown = e => {
    if (list.hidden || !marked()) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); mark((e.key === 'ArrowDown' ? marked()!.nextElementSibling : marked()!.previousElementSibling) ?? marked()); }
    if (e.key === 'Escape') close();
  };
  input.onblur = close;
  $('#flow form').onsubmit = e => { e.preventDefault(); marked()?.click(); };
  // Ones with something going on.
  const rich = data.flows.filter(f => f.steps.length >= 7 && f.steps.length <= 14 && f.steps.filter(s => s.from.length > 1).length >= 2);
  $('#flow .plain').onclick = () => pick(rich[Math.floor(Math.random() * rich.length)]!);
  pick(data.flows.find(f => /karpatka/i.test(f.title)) ?? data.flows[0]!);
}

// What's in the batter
{
  const PARTS = ['Flour', 'Butter and oil', 'Milk, water and other liquid', 'Sugar', 'Eggs'];
  const share = (g: number[], n: number) => (100 * g[n]!) / g.reduce((a, b) => a + b, 0);
  const tip = $('.tip');
  $('#mix .legend').append(...PARTS.map((p, n) => { const s = make('span', `p${n}`, p); return s; }));
  const select = $<HTMLSelectElement>('#mix select');
  select.append(...['kind', ...PARTS].map((p, n) => { const o = make('option', '', n ? `most ${p.toLowerCase()}` : 'kind'); o.value = String(n - 1); return o; }));
  const order = ['Cookies', 'Cakes', 'Breads and buns', 'Pancakes'];
  const draw = () => {
    const by = Number(select.value);
    const sorted = [...data.mixes].sort((a, b) => (by < 0 ? order.indexOf(a.kind) - order.indexOf(b.kind) || share(b.grams, 0) - share(a.grams, 0) : share(b.grams, by) - share(a.grams, by)));
    let kind = '';
    $('#mix .bars').replaceChildren(...sorted.flatMap(m => {
      const row = make('a', 'mix');
      row.href = `${m.id}.html`;
      const bar = make('span', 'share');
      bar.append(...m.grams.flatMap((g, n) => { if (!g) return []; const s = make('span', `p${n}`); s.style.flexGrow = String(share(m.grams, n)); return [s]; }));
      const words = PARTS.map((p, n) => `${p} ${Math.round(share(m.grams, n))}%`);
      row.ariaLabel = `${m.title}: ${words.join(', ')}`;
      row.append(make('span', 'name', m.title), bar);
      const place = (x: number, y: number) => { tip.replaceChildren(make('b', '', m.title), ...words.map((w, n) => make('span', `p${n}`, w))); tip.hidden = false; tip.style.left = `${Math.min(x + 12, innerWidth - tip.offsetWidth - 8)}px`; tip.style.top = `${y + 14}px`; };
      row.onpointermove = e => { if (e.pointerType === 'mouse') place(e.clientX, e.clientY); };
      row.onfocus = () => { const r = row.getBoundingClientRect(); if (row.matches(':focus-visible')) place(r.left, r.bottom - 10); };
      row.onpointerleave = row.onblur = () => { tip.hidden = true; };
      const head = by < 0 && m.kind !== kind ? [make('h3', '', kind = m.kind)] : [];
      return [...head, row];
    }));
  };
  select.onchange = draw;
  draw();
}
