/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import { Fragment, useEffect, useMemo, useState } from 'react';
import { readAmount, scaleAmount, writeGrams } from '../amount.ts';
import type { Food } from '../foods.ts';
import { severalOf, others, sentence, tidy, view, type Piece, type Quantity, type View } from '../lines.ts';
import { applyFindings, formatMinutes, isMade, madeBy, shoppingList, type Advice, type Aside, type Finding, type Note, type Recipe, type Step } from '../model.ts';
import { scaleText, scaleYield } from '../scale.ts';
import { Header } from './Header.tsx';
import { useBeforePaint } from './Home.tsx';
import { Photo } from './Photo.tsx';
import { createCooking, usePrefs } from './store.ts';
import { TagEditor } from './TagEditor.tsx';

/** Everything a recipe page shows, embedded in it so the page can redraw itself. */
export interface RecipeData {
  id: string;
  title: string;
  url: string;
  source: string;
  author?: string;
  description?: string;
  tags: string[];
  /** Widths of the full photo. */
  image?: number[];
  minutes?: number;
  yield?: string;
  video?: string;
  recipes: Recipe[];
  /** Recipe files have steps with their own ingredients; scraped recipes are lines of text. */
  structured: boolean;
  /** The source's sentences by number. */
  original: Record<string, string>;
  corrections: string[];
  incomplete?: string;
  /** The id of the saved link with the whole recipe. */
  full?: string;
  /** Why there is no recipe here. */
  held?: string;
  basis?: string;
  /** The source's own ingredient lines, for recipes we rewrote. */
  sourceLines: Array<{ name: string; lines: string[] }>;
  /** How many reader notes there are. They are fetched when someone opens them. */
  notes: number;
  /** Foods worth finding more recipes with, and how many there are. */
  more: Array<{ key: string; name: string; count: number }>;
  text: string[];
  /** Its line in links.md, for a browser without scripts. */
  edit: string;
  repo: string;
  allTags: Array<[string, number]>;
  otherTags: string[];
  foods: Record<string, Food>;
}

type Cooking = ReturnType<typeof createCooking>;

export function RecipePage({ data: d }: { data: RecipeData }) {
  const [useCooking] = useState(() => createCooking(d.id));
  const cooking = useCooking();
  const [restored, setRestored] = useState(false);
  const [editing, setEditing] = useState(false);
  useBeforePaint(() => {
    void usePrefs.persist.rehydrate();
    void useCooking.persist.rehydrate();
    setRestored(true);
  }, []);

  const recipes = useMemo(() => d.recipes.map((r, n) => {
    const chosen = (r.readers ?? []).filter((_, k) => cooking.applied.includes(`${n}.${k}`));
    return { ...applyFindings(r, chosen), chosen };
  }), [d, cooking.applied]);
  const stepTicks = recipes.flatMap(({ recipe }, n) => recipe.steps.map((_, k) => cooking.ticks.includes(`${n}s${k}`)));
  // Ticking a step means someone is cooking, from then until the last step.
  const active = stepTicks.some(Boolean) && !stepTicks.every(Boolean);
  useScreenOn(active);
  useEffect(() => {
    // Coming back to a recipe in progress opens it where it was left.
    if (restored && active && !location.hash) document.querySelector('.step.next')?.scrollIntoView();
  }, [restored]);

  const only = d.recipes.length === 1;
  const factor = only ? cooking.scale[0] ?? 1 : 1;
  // A change a reader ticked can alter these too.
  const minutes = only ? recipes[0]!.recipe.totalMinutes ?? d.minutes : d.minutes;
  const serves = only ? recipes[0]!.recipe.yield ?? d.yield : d.yield;
  return (
    <>
      <Header label="Search recipes" />
      <main className="wrap page">
        <div className={d.image ? 'lead' : 'lead bare'}>
          {d.image && <Photo id={d.id} widths={d.image} sizes="(max-width: 48rem) calc(100vw - 2rem), 34rem" />}
          <div>
            <h1>{d.title}</h1>
            <p className="meta">
              {minutes ? <b>{formatMinutes(minutes)}</b> : null}
              {serves && <b>{scaleYield(serves, factor)}</b>}
              <span>{d.author && `${d.author}, `}<a href={d.url}>{d.source}</a></span>
              {d.video && <a href={d.video}>Video</a>}
            </p>
            {d.description && !(d.text.length && !d.recipes.length) && <Description text={d.description} />}
            <p className="in">{d.tags.map(t => <a key={t} href={`./?tag=${encodeURIComponent(t)}`}>{t}</a>)}<a className="edit" href={d.edit} onClick={e => { e.preventDefault(); setEditing(true); }}>Edit tags</a></p>
            {!only && d.recipes.length > 0 && (
              <ul className="jump">{d.recipes.map((r, n) => <li key={n}><a href={`#r${n}`}>{r.name}</a>{r.totalMinutes ? ` ${formatMinutes(r.totalMinutes)}` : ''}</li>)}</ul>
            )}
          </div>
        </div>
        {d.incomplete && <p className="warning"><b>This recipe is incomplete.</b> {d.incomplete} {d.full ? <a href={`${d.full}.html`}>Open the whole recipe.</a> : <a href={d.url}>Open the original at {d.source}.</a>}</p>}
        {d.held && <p className="warning"><b>There is no recipe to cook from here.</b> {d.held} <a href={d.url}>Open the page at {d.source}.</a></p>}
        {recipes.map((r, n) => <RecipeSection key={n} n={n} data={d} base={d.recipes[n]!} {...r} only={only} useCooking={useCooking} />)}
        <Origin data={d} />
        {!d.recipes.length && d.text.length > 0 && <section className="saved"><h2>Text saved from the page</h2>{d.text.map((t, k) => <p key={k}>{t}</p>)}</section>}
        {d.notes > 0 && <ReaderNotes id={d.id} count={d.notes} />}
        {d.more.length > 0 && <p className="with">More recipes with {d.more.map((m, k) => <Fragment key={m.key}>{k > 0 && ', '}<a href={`./?food=${m.key}`}>{m.name}</a> ({m.count})</Fragment>)}</p>}
      </main>
      {editing && <TagEditor data={d} onClose={() => setEditing(false)} />}
    </>
  );
}

function ReaderNotes({ id, count }: { id: string; count: number }) {
  const [notes, setNotes] = useState<Note[] | 'failed'>();
  const load = () => { if (!Array.isArray(notes)) fetch(`${id}.json`).then(r => r.json()).then(r => setNotes(r.readerNotes)).catch(() => setNotes('failed')); };
  return (
    <details onToggle={e => { if (e.currentTarget.open) load(); }}>
      <summary>{count} reader {count === 1 ? 'note' : 'notes'}</summary>
      {notes === 'failed' ? <p>The notes could not be loaded. Close this and open it again to retry.</p>
        : !notes ? <p>Loading notes</p>
          : <ol className="notes">{notes.map((c, k) => <li key={k}>{c.author && <><b>{c.author}</b><br /></>}{c.text}</li>)}</ol>}
    </details>
  );
}

/** On phones a long description is cut to three lines so the ingredients stay close to the top. */
function Description({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  const [long, setLong] = useState(false);
  return (
    <>
      <p className={all ? 'about all' : 'about'} ref={el => { if (el && !all) setLong(el.scrollHeight > el.clientHeight + 2); }}>{text}</p>
      {long && !all && <button className="plain" type="button" onClick={() => setAll(true)}>Show full description</button>}
    </>
  );
}

function Origin({ data: d }: { data: RecipeData }) {
  if (!d.structured && !d.corrections.length) return null;
  return (
    <>
      <div className="origin">
        {d.structured && <p>An AI rewrote these steps from {readOn(d.basis) ?? d.source} so that each one lists its own ingredients.</p>}
        {d.corrections.length > 0 && <><h3>About this version</h3><ul>{d.corrections.map((c, k) => <li key={k}>{c}</li>)}</ul></>}
      </div>
      {d.sourceLines.length > 0 && (
        <details>
          <summary>Original ingredient list</summary>
          {d.sourceLines.map((r, n) => <Fragment key={n}>{d.sourceLines.length > 1 && <h3>{r.name}</h3>}<ul className="original">{r.lines.map((l, k) => <li key={k}>{l}</li>)}</ul></Fragment>)}
        </details>
      )}
    </>
  );
}

function Choice<T extends string | number>({ label, options, value, onChange, className }: { label: string; options: Array<[T, string]>; value: T; onChange: (v: T) => void; className?: string }) {
  return <div className={`scale ${className ?? ''}`} role="group" aria-label={label}>{options.map(([v, text]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>)}</div>;
}

/** How amounts read at the moment: scaled, and in grams when asked for and known. */
/** "smittenkitchen.com, read on 2026-12-30" with the date in words, set off by commas. */
const readOn = (basis?: string) => basis?.replace(/(\d{4})-(\d{2})-(\d{2})$/, (_, y, m, d) => `${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][+m - 1]} ${+d}, ${y},`);

interface Reading { factor: number; grams: boolean }
const inGrams = (q: Quantity | undefined, how: Reading) => how.grams && !!q?.grams;
function say(q: Quantity, how: Reading): string {
  const by = q.fixed ? 1 : how.factor;
  return how.grams && q.grams ? writeGrams(q.grams[0] * by, q.grams[1] * by) : q.text.split(', ').map(t => scaleAmount(t, by)).join(', ');
}
/** "1 whole salmon fillet" becomes "2 whole salmon fillets". */
function foodName(v: View, how: Reading): string {
  const count = v.amount && readAmount(v.amount.text)?.parts[0];
  return v.names && count ? (count.high * (v.amount!.fixed ? 1 : how.factor) > 1 ? v.names.many : v.names.one) : v.food;
}
const piece = (p: Piece, how: Reading) => p.text ?? `${say(p.amount!, how)}${p.also && !inGrams(p.amount, how) ? ` (${say(p.also, how)})` : ''} `;
const words = (text: string, how: Reading) => sentence(text).map(p => p.text ?? say(p.amount!, { ...how, grams: false })).join('');

function rowText(v: View, how: Reading): string {
  const also = v.also && !inGrams(v.amount, how) ? `, ${say(v.also, how)}` : '';
  const note = v.note ? `, ${words(v.note, how)}` : '';
  return v.detail ? v.detail.map(p => piece(p, how)).join('') + also + note : [v.amount && say(v.amount, how), foodName(v, how)].filter(Boolean).join(' ') + also + note;
}

/** The food at the left edge, its amount at the right. A choice with several amounts spells them out underneath. */
function Row({ v, how, changed }: { v: View; how: Reading; changed?: boolean }) {
  return (
    <span className={changed ? 'row changed' : 'row'}>
      {v.amount && <span className="amount">{say(v.amount, how)}</span>}{' '}
      <span className="food">
        <b>{foodName(v, how)}</b>
        {v.also && !inGrams(v.amount, how) && `, ${say(v.also, how)}`}
        {v.note && <span className="note">, {words(v.note, how)}</span>}
        {v.recipe && <>, <a href={`${v.recipe}.html`}>see its recipe</a></>}
        {v.amount?.fixed && <span className="note">, the same for any number of servings</span>}
        {v.detail && <span className="detail">{v.detail.map(p => piece(p, how)).join('')}</span>}
      </span>
    </span>
  );
}

const SCALED: Record<number, string> = { 0.5: 'halved', 2: 'doubled', 3: 'tripled' };

function RecipeSection({ n, data: d, base, recipe: r, failed, chosen, only, useCooking }: {
  n: number; data: RecipeData; base: Recipe; recipe: Recipe; failed: Finding[]; chosen: Finding[]; only: boolean; useCooking: Cooking;
}) {
  const { scale, ticks, setScale, toggle } = useCooking();
  const { units, wording, set } = usePrefs();
  const factor = scale[n] ?? 1;
  const how: Reading = { factor, grams: d.structured && units === 'grams' };

  const list = useMemo(() => {
    if (r.lines) return r.lines.map(l => ({ name: l.item, line: l.item, part: undefined, v: undefined, changed: false }));
    const before = new Set(shoppingList(base).map(i => JSON.stringify(i)));
    return shoppingList(r).map(i => ({ name: `${i.part ?? ''} ${view(i).food}`.trim(), line: undefined, part: i.part, v: view(i), changed: !before.has(JSON.stringify(i)) }));
  }, [r, base]);
  const textOf = (i: (typeof list)[number]) => (i.v ? rowText(i.v, how) : scaleText(i.line!, factor));
  const tickOf = (i: (typeof list)[number]) => `${n}i${i.name}`;
  const done = (k: number) => ticks.includes(`${n}s${k}`);
  const last = r.steps.findLastIndex((_, k) => done(k));
  const unweighed = how.grams ? list.filter(i => (i.v?.amount && !i.v.amount.grams) || i.v?.detail?.some(p => p.amount && !p.amount.grams)).length : 0;

  return (
    <section className="recipe" id={`r${n}`}>
      {!only && <><h2>{r.name}</h2><p className="meta">{r.totalMinutes ? <b>{formatMinutes(r.totalMinutes)}</b> : null}{r.yield && <b>{scaleYield(r.yield, factor)}</b>}</p></>}
      {base.readers && base.readers.length > 0 && <Findings n={n} readers={base.readers} chosen={chosen} failed={failed} useCooking={useCooking} />}
      {r.before && r.before.length > 0 && <div className="before"><h3>Before you start</h3><AdviceList list={r.before} say={t => wordsOf(t.text, t.source, d.original, how, wording === 'theirs')} /></div>}
      {r.equipment && r.equipment.length > 0 && (
        <div className="before"><h3>Equipment</h3><ul>{r.equipment.map((t, k) => (
          <li key={k}>{t.qty && `${scaleAmount(t.qty, t.grows ? Math.max(1, factor) : 1)} `}{t.grows && factor > 1 && t.qty === '1' ? severalOf(t.item) : t.item}{t.note && <span className="note">, {t.note}</span>}</li>
        ))}</ul></div>
      )}
      <div className="cook">
        <div className="need">
          <div className="head"><h3>Ingredients</h3><Choice label="Scale the amounts" options={[[0.5, '½×'], [1, '1×'], [2, '2×'], [3, '3×']]} value={factor} onChange={f => setScale(n, f)} /></div>
          {d.structured && <Choice className="units" label="Units" options={[['written', 'As written'], ['grams', 'Grams']]} value={units} onChange={u => set({ units: u })} />}
          {how.grams && <p className="note">Weights the recipe does not give are typical ones for each food.{unweighed > 0 && ` ${unweighed === 1 ? 'One amount has no known weight and stays' : `${unweighed} amounts have no known weight and stay`} as written.`}</p>}
          <ul className="list">{list.map((i, k) => (
            <Fragment key={`${i.name}${k}`}>
              {i.part && i.part !== list[k - 1]?.part && <li className="group">{i.part}</li>}
              <li><label><input className="tick" type="checkbox" checked={ticks.includes(tickOf(i))} onChange={() => toggle('ticks', tickOf(i))} />{i.v ? <Row v={i.v} how={how} changed={i.changed} /> : <span>{textOf(i)}</span>}</label></li>
            </Fragment>
          ))}</ul>
          <Copy some={list.some(i => ticks.includes(tickOf(i)))} text={() => {
            const left = list.filter(i => !ticks.includes(tickOf(i)));
            return left.map((i, k) => (i.part && i.part !== left[k - 1]?.part ? `${k ? '\n' : ''}${i.part}\n` : '') + textOf(i)).join('\n');
          }} />
        </div>
        <div>
          <div className="head"><h3>Steps</h3>{r.steps.some(s => s.source) && <Choice className="wording" label="Wording of the steps" options={[['ours', 'Rewritten'], ['theirs', 'Original']]} value={wording} onChange={w => set({ wording: w })} />}</div>
          {n === 0 && <p className="note awake">Tick a step to keep the screen on.</p>}
          {factor !== 1 && <p className="hint">The ingredients are {SCALED[factor]}. {!d.structured ? 'Amounts written in these steps are not.' : wording === 'theirs' ? 'Amounts in the original wording are not.' : 'Pan sizes and times are as written.'}</p>}
          <ol className="steps">{r.steps.map((s, k) => (
            <Fragment key={s.id ?? k}>
              {s.part && s.part !== r.steps[k - 1]?.part && <li className="group">{s.part}</li>}
              <StepItem step={s} k={k} recipe={r} original={d.original} how={how} theirs={wording === 'theirs'} done={done(k)} next={last >= 0 && k === last + 1}
                changed={JSON.stringify(s) !== JSON.stringify(base.steps.find(x => x.id === s.id))} onTick={() => toggle('ticks', `${n}s${k}`)} />
            </Fragment>
          ))}</ol>
          {r.notes && r.notes.length > 0 && <div className="keep"><h3>Good to know</h3><AdviceList list={r.notes} say={t => wordsOf(t.text, t.source, d.original, how, wording === 'theirs')} /></div>}
        </div>
      </div>
    </section>
  );
}

function AdviceList({ list, say }: { list: Advice[]; say: (t: Advice) => string }) {
  return <ul className="advice">{list.map((t, k) => <li key={k}>{t.title && <b>{t.title}</b>}<span>{say(t)}</span></li>)}</ul>;
}

const ASIDES: Record<Aside['kind'], string> = { or: 'Another way', repeat: 'Repeat', careful: 'Careful', know: 'Good to know' };

function wordsOf(ours: string, source: string[] | undefined, original: Record<string, string>, how: Reading, theirs: boolean): string {
  const said = theirs && source?.map(n => original[n]).filter(Boolean).join(' ');
  return said || words(ours, how);
}

function StepItem({ step: s, k, recipe: r, original, how, theirs, done, next, changed, onTick }: {
  step: Step; k: number; recipe: Recipe; original: Record<string, string>; how: Reading; theirs: boolean; done: boolean; next: boolean; changed: boolean; onTick: () => void;
}) {
  const rows = (s.ingredients ?? []).flatMap((i, key) => {
    if (!isMade(i)) return [<li key={key}><Row v={view(i)} how={how} /></li>];
    const from = r.steps.findIndex(x => madeBy(x).includes(i.from));
    // What the last step just left in the bowl needs no reminder, unless only part of it is used.
    if (from === k - 1 && madeBy(r.steps[from]!).length === 1 && !i.qty && !i.note && !i.optional) return [];
    const also = others(i.also);
    return [<li key={key}><span className="row">{i.qty && <span className="amount">{say({ text: tidy(i.qty) }, how)}</span>} <span className="food">{i.from} <span className="note">from step {from + 1}{also && `, ${say(also, how)}`}{i.note && `, ${i.note}`}{i.optional && ', optional'}</span></span></span></li>];
  });
  // Said where the waiting starts, so it is read in time to use it.
  const meanwhile = r.steps.flatMap((x, m) => (s.id && x.during === s.id ? [m + 1] : []));
  return (
    <li className={['step', done && 'done', next && 'next'].filter(Boolean).join(' ')}>
      <label><input type="checkbox" checked={done} onChange={onTick} aria-label={`Step ${k + 1} done`} /><span className="n">{k + 1}</span>{s.title && <span className="title">{words(s.title, how)}{s.optional && <span className="note">, optional</span>}</span>}</label>
      {!(done && s.title) && (
        <div>
          {changed && <p className="note">Changed by a note you ticked.</p>}
          <p>{wordsOf(s.instruction, s.source, original, how, theirs && !changed)}</p>
          {rows.length > 0 && <ul className="uses">{rows}</ul>}
          {!(theirs && !changed && s.source) && s.asides?.map((a, m) => <p key={m} className={`aside ${a.kind}`}><b>{ASIDES[a.kind]}</b> {words(a.text, how)}</p>)}
          {meanwhile.length > 0 && <p className="meanwhile">While you wait, do step {meanwhile.join(' and step ')}.</p>}
        </div>
      )}
    </li>
  );
}

function Findings({ n, readers, chosen, failed, useCooking }: { n: number; readers: Finding[]; chosen: Finding[]; failed: Finding[]; useCooking: Cooking }) {
  const { applied, toggle } = useCooking();
  const clash = chosen.filter(f => failed.includes(f));
  return (
    <details className="readers" open={chosen.length > 0 || undefined}>
      <summary>What readers found{chosen.length > 0 && ` (${chosen.length} used here)`}</summary>
      {readers.some(f => f.change) && <p className="note">Tick one to change the recipe on this page.</p>}
      <ul>{readers.map((f, k) => {
        const text = <span>{f.says} <span className="note">{f.people ?? ''}</span></span>;
        const name = `${n}.${k}`;
        return <li key={k}>{f.change ? <label><input className="tick" type="checkbox" checked={applied.includes(name)} onChange={() => toggle('applied', name)} />{text}</label> : text}</li>;
      })}</ul>
      {clash.length > 0 && <p className="hint">This does not fit with the others you ticked, so it was left out: {clash.map(f => f.says).join(' ')}</p>}
    </details>
  );
}

function Copy({ some, text }: { some: boolean; text: () => string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button className="plain copy" type="button" onClick={async () => { await navigator.clipboard.writeText(text()); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>
      {copied ? 'Copied' : some ? 'Copy unticked ingredients' : 'Copy ingredients'}
    </button>
  );
}

function useScreenOn(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | undefined;
    let over = false;
    const hold = async () => {
      if (document.visibilityState !== 'visible') return;
      const got = await navigator.wakeLock.request('screen').catch(() => undefined);
      if (over) void got?.release(); else lock = got;
    };
    void hold();
    // The browser drops the lock when the tab is hidden.
    document.addEventListener('visibilitychange', hold);
    return () => { over = true; document.removeEventListener('visibilitychange', hold); void lock?.release(); };
  }, [on]);
}
