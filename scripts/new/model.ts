/** What a recipe is, and what can be done with one without reading any files. The page uses this too. */
import { addAmounts } from './amount.ts';
import { findFood } from './foods.ts';

/** An ingredient of a scraped recipe is one line of text. */
export interface Line { item: string }

/** One food and how much of it. */
export interface Bought {
  qty?: string;
  /** The same amount said another way by the source: a weight, a volume or a count. */
  also?: string | string[];
  /** Does not change with the servings, such as oil that fills the pot halfway. */
  fixed?: boolean;
  item: string;
  note?: string;
  optional?: boolean;
  /** The source does not say which form it means, and nothing in the recipe settles it. The page says so. */
  unclear?: boolean;
  /** Another saved link that says how to make it, by its id. */
  recipe?: string;
}
/** Either/or. Every option is complete and none is the main one; a list is a set used together. */
export interface Choice {
  or: Array<Bought | Bought[]>;
  /** The amount is for the options together: "all" of them mixed, or "any", one or a mix. */
  mix?: 'all' | 'any';
  also?: string | string[];
  note?: string;
  optional?: boolean;
}
/** Something an earlier step made, by name. `qty` is set when only part of it is used. */
export interface Made { from: string; qty?: string; also?: string | string[]; note?: string; optional?: boolean }
export type StepIngredient = Bought | Choice | Made;
export const isMade = (i: StepIngredient): i is Made => 'from' in i;
export const isChoice = (i: StepIngredient): i is Choice => 'or' in i;
/** The rows of a choice, or the row itself. */
export const eachBought = (i: Bought | Choice): Bought[] => (isChoice(i) ? i.or.flat() : [i]);

/** Times the source states, using the low end of a range. */
export interface Minutes {
  /** Hands-on. */
  active?: number;
  /** Time you can walk away. "until ready" when the source gives a sign but no time. */
  wait?: number | 'until ready' | 'overnight';
  /** The source says at least this long. */
  atLeast?: boolean;
  /** What the time is for when it is not the whole step: "side", "batch", "pancake". */
  per?: string;
}
/** A tool worth knowing about before starting. */
export interface Tool {
  item: string;
  /** How many. */
  qty?: string;
  /** More are needed when the recipe is made larger: two cakes take two pans. */
  grows?: boolean;
  note?: string;
}

export interface Step {
  id?: string;
  part?: string;
  title?: string;
  /** The whole step can be skipped. */
  optional?: boolean;
  instruction: string;
  /** Id of an earlier, unattended step this one happens alongside. */
  during?: string;
  minutes?: Minutes;
  ingredients?: StepIngredient[];
  asides?: Aside[];
  makes?: string | string[];
  /** The source sentences this step carries, as numbered by `recipes source`: "3.2" is the second sentence of step 3. */
  source?: string[];
}
/** A comment someone left on the source page. */
export interface Note { author?: string; text: string }

/** Storage, make-ahead and general advice, with the sentences it comes from. */
export interface Advice {
  /** A few words saying what it is about: "Make ahead", "Storing", "Dorayaki". */
  title?: string;
  text: string;
  source?: string[];
}
/** Something in a step that is not simply the next thing to do. Each kind has its own look on the page. */
export interface Aside {
  /** or: another way to do this step. repeat: work that goes round until something runs out. careful: a danger or a common mistake. know: anything else worth knowing here. */
  kind: 'or' | 'repeat' | 'careful' | 'know';
  text: string;
}
export const madeBy = (s: Step): string[] => [s.makes ?? []].flat();

export interface Recipe {
  name: string;
  yield?: string;
  totalMinutes?: number;
  /** Scraped recipes only. In a recipe file each step has its own, and shoppingList() adds them up. */
  lines?: Line[];
  steps: Step[];
  /** What to buy when one thing is split into several rows: two limes that give juice and wedges. */
  buy?: Whole[];
  equipment?: Tool[];
  /** Advice for the whole recipe, to read before starting. */
  before?: Advice[];
  /** What helps afterwards: storage, make-ahead, other ways to do it. */
  notes?: Advice[];
  /** Drawn from the comments; see "Reader notes" in recipes/README.md. */
  readers?: Finding[];
}

/** One thing to buy, and the rows of the steps, by name, that all come from it. With `part`, only the rows of that part. */
export interface Whole { qty: string; also?: string | string[]; item: string; note?: string; gives: string[]; part?: string }

/** One entry in the list at the top of a recipe: the same food from several steps is added together. */
export type Needed = (Bought | Choice) & { part?: string };

const foodKey = (b: Bought) => findFood(b.item) ?? b.item.toLowerCase();
const rowKey = (i: Bought | Choice) => (isChoice(i) ? i.or.map(o => [o].flat().map(foodKey).join('+')).join('|') : foodKey(i)) + (i.optional ? '?' : '');

/** Second amounts add up only when both have them in the same units. */
function addAlso(a?: string | string[], b?: string | string[]): string[] | undefined {
  const [x, y] = [[a ?? []].flat(), [b ?? []].flat()];
  const sums = x.map((s, n) => addAmounts(s, y[n])!);
  return x.length && x.length === y.length && !sums.some(s => s.includes('+')) ? sums : undefined;
}

/** "freshly ground, to season" and "freshly ground, to serve" say "freshly ground" once. */
function joinNotes(a?: string, b?: string): string | undefined {
  const said = a?.split(/[,;] /) ?? [];
  const more = b?.split(', ').filter(x => !said.includes(x)).join(', ');
  return [a, more].filter(Boolean).join('; ') || undefined;
}

function addBought(a: Bought, b: Bought): Bought {
  if (a.qty && !b.qty) return { ...a, note: [a.note, `plus more ${(b.note ?? '').replace(/^(plus )?more\b,?\s*/, '')}`.trim()].filter(Boolean).join(', ') };
  if (b.qty && !a.qty) return addBought(b, a);
  return {
    ...a,
    qty: addAmounts(a.qty, b.qty),
    also: addAlso(a.also, b.also),
    note: joinNotes(a.note, b.note),
  };
}

export function shoppingList(recipe: Recipe): Needed[] {
  const list: Needed[] = [];
  for (const step of recipe.steps) {
    for (const i of step.ingredients ?? []) {
      if (isMade(i)) continue;
      const at = list.findIndex(n => n.part === step.part && rowKey(n) === rowKey(i));
      const same = list[at];
      if (!same) list.push({ ...i, part: step.part });
      else if (isChoice(same) && isChoice(i)) {
        list[at] = { ...same, or: same.or.map((o, n) => (Array.isArray(o) ? o.map((x, k) => addBought(x, (i.or[n] as Bought[])[k]!)) : addBought(o, i.or[n] as Bought))) };
      } else if (!isChoice(same) && !isChoice(i)) list[at] = { ...addBought(same, i), part: step.part };
    }
  }
  // The steps keep the juice and the wedges; the list has the limes, where the first of them was.
  for (const { gives, part, ...whole } of recipe.buy ?? []) {
    const from = list.filter(n => !isChoice(n) && gives.includes(n.item) && (!part || n.part === part));
    if (!from.length) continue;
    list[list.indexOf(from[0]!)] = { ...whole, part: from[0]!.part };
    for (const n of from.slice(1)) list.splice(list.indexOf(n), 1);
  }
  return list;
}

/** What the comments add. The lists are the numbers of the comments; on pages read live, the numbers of their lines. */
/** A comment's number, or on a page read live its line, or all the lines of one person's comment. */
export type Cited = number | string | Array<number | string>;
export interface Finding {
  says: string;
  /** People who did it. */
  tried?: Cited[];
  /** People who only suggested it, planned it, asked, or passed on a fact. */
  said?: Cited[];
  /** People who did it and disagree. */
  against?: Cited[];
  /** Who that is, in words, worked out when the site is built: "3 tried it, 1 disagrees". */
  people?: string;
  /** What to do to the recipe if the reader wants to follow it. */
  change?: Change[];
}
/** One edit. Ingredients are found by the name the step gives them, or made things by theirs. */
export interface Change {
  /** The step to edit. Left out when `recipe` is set. */
  step?: string;
  /** New values for the whole recipe, when a change alters how long it takes, how much it makes or what it needs. */
  recipe?: { yield?: string; totalMinutes?: number; equipment?: Tool[]; buy?: Whole[] };
  /** New times for the step, or null when the new way gives none. */
  minutes?: Step['minutes'] | null;
  /** A new step to put after this one, or before them all when `step` is "start". */
  addStep?: Step;
  removeStep?: boolean;
  /** A new name for what the step makes. */
  makes?: Step['makes'];
  /** Words in the title, instruction or an aside, and what to put in their place. */
  replace?: [string, string];
  item?: string;
  /** New values for the fields of that ingredient; null takes a field away. */
  set?: Partial<Record<keyof Bought | 'from', Bought[keyof Bought] | null>>;
  remove?: boolean;
  add?: StepIngredient;
}

/** Every comment a finding rests on. */
/** How many tried it, mentioned it and disagree. Counts people, not comments, since some comment more than once. */
export function countPeople(f: Finding, notes: Note[]): [number, number, number] {
  const count = (list: Finding['tried']) => new Set((list ?? []).map(c => [c].flat()[0]!).map(n => (typeof n === 'number' ? notes[n - 1]?.author ?? n : n))).size;
  return [count(f.tried), count(f.said), count(f.against)];
}
export const citedNotes = (f: Finding) => [...(f.tried ?? []), ...(f.said ?? []), ...(f.against ?? [])].flat();

/** Only what a change adds to a list and takes away from it, so two ticked changes can each swap a pan or a lemon. */
function merged<T>(before: T[] = [], now: T[] = [], next: T[]): T[] {
  const has = (list: T[], x: T) => list.some(y => JSON.stringify(y) === JSON.stringify(x));
  return [...now.filter(x => has(next, x) || !has(before, x)), ...next.filter(x => !has(before, x) && !has(now, x))];
}

/** The recipe with the changes made, and any that no longer fit because another change got there first. */
export function applyChanges(recipe: Recipe, changes: Change[], base = recipe): { recipe: Recipe; failed: Change[] } {
  const copy: Recipe = JSON.parse(JSON.stringify(recipe));
  const failed: Change[] = [];
  const swapped = new Set<string>();
  for (const c of changes) {
    if (c.recipe) {
      const { equipment, buy, ...rest } = c.recipe;
      Object.assign(copy, rest);
      if (equipment) copy.equipment = merged(base.equipment, copy.equipment, equipment);
      if (buy) copy.buy = merged(base.buy, copy.buy, buy);
      continue;
    }
    if (c.addStep && c.step === 'start') { copy.steps.unshift(c.addStep); continue; }
    const step = copy.steps.find(s => s.id === c.step);
    const named = (i: StepIngredient) => (isMade(i) ? i.from === c.item : eachBought(i).some(b => b.item === c.item));
    const at = step?.ingredients?.findIndex(named) ?? -1;
    if (!step) failed.push(c);
    else if (c.minutes === null) delete step.minutes;
    else if (c.minutes) step.minutes = c.minutes;
    else if (c.makes) step.makes = c.makes;
    else if (c.addStep) copy.steps.splice(copy.steps.indexOf(step) + 1, 0, c.addStep);
    else if (c.removeStep) {
      copy.steps.splice(copy.steps.indexOf(step), 1);
      for (const x of copy.steps) if (x.during === step.id) delete x.during;
    }
    else if (c.replace) {
      const [from, to] = c.replace;
      let found = false;
      const swap = (text: string) => { if (text.includes(from)) found = true; return text.replaceAll(from, to); };
      step.instruction = swap(step.instruction);
      if (step.title) step.title = swap(step.title);
      // Replacing all of an aside with nothing takes it away.
      step.asides &&= step.asides.map(x => ({ ...x, text: swap(x.text) })).filter(x => x.text.trim());
      const key = `${c.step} ${from} -> ${to}`; // A finding may name the title and the instruction separately.
      if (!found && !swapped.has(key)) failed.push(c);
      swapped.add(key);
    } else if (c.add) (step.ingredients ??= []).push(c.add);
    else if (at < 0) failed.push(c);
    else if (c.remove) step.ingredients!.splice(at, 1);
    else if (c.set && 'or' in c.set) failed.push(c); // An either/or is replaced with remove and add.
    else if (c.set) {
      const found = step.ingredients![at]!;
      const row = (isMade(found) ? found : eachBought(found).find(b => b.item === c.item)!) as unknown as Record<string, unknown>;
      for (const [field, value] of Object.entries(c.set)) if (value === null) delete row[field]; else row[field] = value;
    }
  }
  return { recipe: copy, failed };
}

/** The recipe with every finding a reader ticked. One that clashes with an earlier one is left out whole, never half applied. */
export function applyFindings(recipe: Recipe, chosen: Finding[]): { recipe: Recipe; failed: Finding[] } {
  const failed: Finding[] = [];
  let now = recipe;
  for (const f of chosen) {
    const next = applyChanges(now, f.change ?? [], recipe);
    if (next.failed.length) failed.push(f);
    else now = next.recipe;
  }
  return { recipe: now, failed };
}

export function formatMinutes(total: number): string {
  if (total < 60) return `${total} min`;
  if (total >= 2880) return `${Math.round(total / 1440)} days`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}
