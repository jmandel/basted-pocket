/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
/** Scaling, ticking off, copying and keeping the screen on for a recipe page. */
import { scaleLine, scaleYield } from './scale.ts';

const list = sessionStorage.getItem('list');
if (list) document.querySelector<HTMLAnchorElement>('.brand')!.href = './?' + list;

// On phones a long description is cut to three lines so the ingredients stay close to the top.
const about = document.querySelector<HTMLElement>('#about');
const more = document.querySelector<HTMLButtonElement>('#more');
if (about && more && about.scrollHeight > about.clientHeight + 2) more.hidden = false;
more?.addEventListener('click', () => { about!.classList.add('all'); more.hidden = true; });

// Ticks last a day, so the next time the recipe is cooked it starts clean.
const key = 'ticks-' + document.body.dataset.id;
const boxes = [...document.querySelectorAll<HTMLInputElement>('input[data-tick]')];
const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as { at: number; on: string[] } | null;
if (saved && Date.now() - saved.at < 864e5) boxes.forEach(b => (b.checked = saved.on.includes(b.dataset.tick!)));
else localStorage.removeItem(key);
document.addEventListener('change', e => {
  if (!(e.target as HTMLElement).matches('input[data-tick]')) return;
  const on = boxes.filter(b => b.checked).map(b => b.dataset.tick!);
  if (on.length) localStorage.setItem(key, JSON.stringify({ at: Date.now(), on }));
  else localStorage.removeItem(key);
});

for (const recipe of document.querySelectorAll<HTMLElement>('.recipe')) {
  const amounts = [...recipe.querySelectorAll<HTMLElement>('.q')].map(el => ({ el, text: el.textContent! }));
  const yields = [...recipe.querySelectorAll<HTMLElement>('[data-yield]'), ...(recipe.dataset.only ? document.querySelectorAll<HTMLElement>('.lead [data-yield]') : [])]
    .map(el => ({ el, text: el.textContent! }));
  const buttons = [...recipe.querySelectorAll<HTMLButtonElement>('.scale button')];
  const hint = recipe.querySelector<HTMLElement>('.hint');

  buttons.forEach(button => button.addEventListener('click', () => {
    const factor = Number(button.dataset.factor);
    buttons.forEach(b => b.setAttribute('aria-pressed', String(b === button)));
    if (hint) hint.hidden = factor === 1;
    for (const { el, text } of amounts) {
      el.replaceChildren(...scaleLine(text, factor).map(piece => {
        if (!piece.changed) return document.createTextNode(piece.text);
        const b = document.createElement('b');
        b.textContent = piece.text;
        return b;
      }));
    }
    for (const { el, text } of yields) el.textContent = scaleYield(text, factor);
  }));

  const copy = recipe.querySelector<HTMLButtonElement>('.copy');
  copy?.addEventListener('click', async () => {
    const lines = [...recipe.querySelectorAll('.need label > span')].map(el => el.textContent!.replace(/\s+/g, ' ').trim());
    await navigator.clipboard.writeText(lines.join('\n'));
    copy.textContent = 'Copied';
    setTimeout(() => (copy.textContent = 'Copy ingredients'), 2000);
  });
  if (copy && !navigator.clipboard) copy.hidden = true;
}

const awake = document.querySelector<HTMLInputElement>('#awake');
if (awake && 'wakeLock' in navigator) {
  awake.closest('label')!.hidden = false;
  let lock: WakeLockSentinel | undefined;
  const sync = async () => {
    if (awake.checked && document.visibilityState === 'visible') {
      try { lock = await navigator.wakeLock.request('screen'); } catch { awake.checked = false; }
    } else if (!awake.checked) { await lock?.release(); lock = undefined; }
  };
  awake.addEventListener('change', sync);
  // The browser drops the lock when the tab is hidden.
  document.addEventListener('visibilitychange', sync);
}
