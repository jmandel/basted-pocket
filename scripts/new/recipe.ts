/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
/** Scaling, ticking off, copying and keeping the screen on for a recipe page. */
import { measurable, scaleText, scaleYield } from './scale.ts';

const list = sessionStorage.getItem('list');
if (list) document.querySelector<HTMLAnchorElement>('.brand')!.href = './?' + list;

// On phones a long description is cut to three lines so the ingredients stay close to the top.
const about = document.querySelector<HTMLElement>('#about');
const more = document.querySelector<HTMLButtonElement>('#more');
if (about && more && about.scrollHeight > about.clientHeight + 2) more.hidden = false;
more?.addEventListener('click', () => { about!.classList.add('all'); more.hidden = true; });

// Ticks and the chosen scale survive a reload, which phones do on their own, but only for a day,
// so the next time the recipe is cooked it starts clean.
interface Saved { at: number; on: string[]; scale: Record<string, number> }
const key = 'cooking-' + document.body.dataset.id;
const stored = JSON.parse(localStorage.getItem(key) ?? 'null') as Saved | null;
const state: Saved = stored && Date.now() - stored.at < 864e5 ? stored : { at: 0, on: [], scale: {} };
const save = () => {
  state.at = Date.now();
  if (state.on.length || Object.keys(state.scale).length) localStorage.setItem(key, JSON.stringify(state));
  else localStorage.removeItem(key);
};

const boxes = [...document.querySelectorAll<HTMLInputElement>('input[data-tick]')];
const COPY = 'Copy ingredients';
function showTicks() {
  for (const recipe of document.querySelectorAll('.recipe')) {
    const steps = [...recipe.querySelectorAll('.step')];
    const done = (s: Element) => s.querySelector<HTMLInputElement>('input')!.checked;
    const next = steps.some(done) ? steps[steps.findLastIndex(done) + 1] : undefined;
    steps.forEach(s => s.classList.toggle('next', s === next));
    const copy = recipe.querySelector('.copy');
    if (copy) copy.textContent = recipe.querySelector('.need input:checked') ? 'Copy unticked ingredients' : COPY;
  }
}
boxes.forEach(b => (b.checked = state.on.includes(b.dataset.tick!)));
showTicks();
document.addEventListener('change', e => {
  if (!(e.target as HTMLElement).matches('input[data-tick]')) return;
  state.on = boxes.filter(b => b.checked).map(b => b.dataset.tick!);
  save();
  showTicks();
});

const SCALED: Record<string, string> = { '0.5': 'halved', '2': 'doubled', '3': 'tripled' };
document.querySelectorAll<HTMLElement>('.recipe').forEach((recipe, n) => {
  const amounts = [...recipe.querySelectorAll<HTMLElement>('.q')].map(el => ({ el, text: el.textContent! }));
  const yields = [...recipe.querySelectorAll<HTMLElement>('[data-yield]'), ...(recipe.dataset.only ? document.querySelectorAll<HTMLElement>('.lead [data-yield]') : [])]
    .map(el => ({ el, text: el.textContent! }));
  const buttons = [...recipe.querySelectorAll<HTMLButtonElement>('.scale button')];
  const hint = recipe.querySelector<HTMLElement>('.hint')!;

  const scale = (factor: number) => {
    buttons.forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.factor) === factor)));
    hint.hidden = factor === 1;
    hint.textContent = `The ingredients are ${SCALED[factor]}. ${hint.dataset.rest}`;
    for (const { el, text } of amounts) el.textContent = factor === 1 ? text : measurable(scaleText(text, factor));
    for (const food of recipe.querySelectorAll<HTMLElement>('b[data-many]')) {
      const count = food.closest('.row')!.querySelector('.amount')?.textContent ?? '';
      food.textContent = (/^(?:1|½|¼|¾|⅓|⅔)(?!\d|½|¼|¾|⅓|⅔)/.test(count) ? food.dataset.one : food.dataset.many)!;
    }
    for (const { el, text } of yields) el.textContent = scaleYield(text, factor);
  };
  if (state.scale[n]) scale(state.scale[n]);
  buttons.forEach(button => button.addEventListener('click', () => {
    const factor = Number(button.dataset.factor);
    scale(factor);
    if (factor === 1) delete state.scale[n];
    else state.scale[n] = factor;
    save();
  }));

  const copy = recipe.querySelector<HTMLButtonElement>('.copy');
  if (copy && !navigator.clipboard) copy.hidden = true;
  copy?.addEventListener('click', async () => {
    const text = (el: Element | null) => el?.textContent!.replace(/\s+/g, ' ').trim() ?? '';
    const lines: string[] = [];
    let part = '';
    for (const li of recipe.querySelectorAll('.need li')) {
      if (li.matches('.group')) { part = text(li); continue; }
      if (li.querySelector('input:checked')) continue;
      if (part) lines.push(...(lines.length ? [''] : []), part);
      part = '';
      const row = li.querySelector('.row');
      const detail = row?.querySelector('.detail') ?? null;
      if (detail) lines.push(text(detail) + text(row!.querySelector('.food > .note')));
      else lines.push(row ? [text(row.querySelector('.amount')), text(row.querySelector('.food'))].filter(Boolean).join(' ') : text(li.querySelector('label > span')));
    }
    await navigator.clipboard.writeText(lines.join('\n'));
    copy.textContent = 'Copied';
    setTimeout(showTicks, 2000);
  });
});

// Ticking a step means someone is cooking, so the screen stays on from then until the last step.
const cooking = () => {
  const steps = boxes.filter(b => b.closest('.step'));
  return steps.some(b => b.checked) && !steps.every(b => b.checked);
};
if ('wakeLock' in navigator) {
  document.getElementById('awake')?.removeAttribute('hidden');
  let lock: WakeLockSentinel | undefined;
  const sync = async () => {
    if (cooking() && document.visibilityState === 'visible') {
      if (!lock || lock.released) lock = await navigator.wakeLock.request('screen').catch(() => undefined);
    } else {
      await lock?.release();
      lock = undefined;
    }
  };
  document.addEventListener('change', sync);
  // The browser drops the lock when the tab is hidden.
  document.addEventListener('visibilitychange', sync);
  sync();
}
// Coming back to a recipe in progress opens it where it was left.
if (cooking() && !location.hash) document.querySelector('.step.next')?.scrollIntoView();
