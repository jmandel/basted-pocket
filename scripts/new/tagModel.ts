/** Learns from the tags already given, so a new recipe can be offered the likely ones. The phone app applies the result with scripts/shared/suggest.js. */
import { readFileSync } from 'fs';
import { eachBought, isMade, type Entry } from './data.ts';
import { FOODS } from './foods.ts';

export interface TagModel { foods: Record<string, string[]>; tags: Record<string, { base: number; sure: number; words: Record<string, number>; never?: string; /** Tags it is hardly ever given with. */ apart: string[] }> }
export interface Asked { title: string; ingredients: string[]; host: string }
export interface Suggestion { tag: string; likely: number; sure: boolean }
const { tagFeatures, tagSplit, suggestTags } = new Function(`${readFileSync('scripts/shared/suggest.js', 'utf8')}; return { tagFeatures, tagSplit, suggestTags };`)() as {
  tagFeatures: (foods: TagModel['foods'], recipe: Asked) => Map<string, number>; tagSplit: (s: string) => string[]; suggestTags: (model: TagModel, recipe: Asked) => Suggestion[];
};
export { suggestTags };

/** Not something a recipe shows. */
const PERSONAL = new Set(['tried-and-true']);
/** A tag that would be plainly wrong for a recipe with one of these. */
const NEVER: Record<string, string> = { veg: 'in meat and fish' };
const FEWEST = 8;
/** How often a tag that is ticked by itself has to be right, on recipes it was not learned from. */
const RIGHT = 0.85;
/** And the last few it would tick have to be right this often, so many easy ones do not carry the doubtful ones. */
const RIGHT_AT_EDGE = 0.6;
const FOLDS = 5;
/** Features kept for each tag. */
const KEPT = 300;

export const asked = (e: Entry): Asked => ({
  title: e.title, host: new URL(e.url).hostname,
  ingredients: e.scraped.some(r => r.lines?.length) ? e.scraped.flatMap(r => r.lines!.map(l => l.item))
    : e.recipes.flatMap(r => r.steps).flatMap(s => s.ingredients ?? []).flatMap(i => (isMade(i) ? [] : eachBought(i).map(b => b.item))),
});

function foodGroups(): TagModel['foods'] {
  const foods: TagModel['foods'] = Object.create(null);
  for (const [key, food] of Object.entries(FOODS)) {
    // Salt, oil and the like are in everything and say nothing.
    if (food.staple) continue;
    const groups = new Set<string>([`in ${food.aisle}`, ...(food.contains ?? []).map(c => `has ${c}`)]);
    for (let at: string | undefined = key; at && !groups.has(at); at = FOODS[at]?.kind ?? FOODS[at]?.of) groups.add(at);
    for (const name of [food.name, food.plural, ...(food.aka ?? [])]) if (name) foods[tagSplit(name).join(' ')] ??= [...groups];
  }
  return foods;
}

interface Example { at: number[]; value: number[]; tags: Set<string> }

/** Logistic regression, one tag at a time, with steps that shrink for features seen often. The same input always gives the same result. */
function learn(examples: Example[], size: number, tag: string): { base: number; weights: Float64Array } {
  const weights = new Float64Array(size);
  const seen = new Float64Array(size).fill(1e-6);
  const tagged = examples.filter(e => e.tags.has(tag)).length;
  let base = Math.log((tagged + 1) / (examples.length - tagged + 1));
  let seenBase = 1e-6;
  const n = examples.length;
  let stride = 7;
  while (n % stride === 0) stride += 2;
  for (let round = 0; round < 40; round++) {
    for (let k = 0; k < n; k++) {
      const { at, value, tags } = examples[(k * stride + round) % n]!;
      let sum = base;
      for (let q = 0; q < at.length; q++) sum += weights[at[q]!]! * value[q]!;
      const off = 1 / (1 + Math.exp(-sum)) - (tags.has(tag) ? 1 : 0);
      for (let q = 0; q < at.length; q++) {
        const j = at[q]!;
        const slope = off * value[q]! + 0.001 * weights[j]!;
        seen[j]! += slope * slope;
        weights[j]! -= (0.5 * slope) / Math.sqrt(seen[j]!);
      }
      seenBase += off * off;
      base -= (0.1 * off) / Math.sqrt(seenBase);
    }
  }
  return { base, weights };
}

export interface TagScore { tag: string; count: number; right: number; wrong: number; sure: number; /** Recipes without the tag that a model which had not seen them would tick it for. */ missing: Entry[] }

export function learnTags(entries: Entry[]): { model: TagModel; scores: TagScore[]; /** For each recipe, the likely tags it does not have, judged without having seen it. */ others: Map<string, string[]> } {
  const foods = foodGroups();
  const known = entries.filter(e => e.recipes.length && e.tags.length);
  const features = known.map(e => tagFeatures(foods, asked(e)));
  const uses = new Map<string, number>();
  for (const f of features) for (const w of f.keys()) uses.set(w, (uses.get(w) ?? 0) + 1);
  const words = [...uses].filter(([, n]) => n >= 3).map(([w]) => w);
  const place = new Map(words.map((w, n) => [w, n]));
  const examples = features.map((f, n): Example => {
    const kept = [...f].filter(([w]) => place.has(w));
    return { at: kept.map(([w]) => place.get(w)!), value: kept.map(([, v]) => v), tags: new Set(known[n]!.tags) };
  });

  const counts = new Map<string, number>();
  for (const e of known) for (const t of e.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  const model: TagModel = { foods, tags: {} };
  const scores: TagScore[] = [];
  const offers = new Map<string, Array<{ tag: string; likely: number }>>();
  const learnable = [...counts].filter(([t, n]) => n >= FEWEST && !PERSONAL.has(t)).sort((a, b) => b[1] - a[1]);
  for (const [tag, count] of learnable) {
    const never = NEVER[tag];
    // How likely each recipe looks to a model that has not seen it decides from where a tag is ticked by itself.
    const guesses = examples.flatMap((e, n) => (never && features[n]!.has(`f:${never}`) ? [] : [{ n, tagged: e.tags.has(tag), likely: 0 }]));
    for (let fold = 0; fold < FOLDS; fold++) {
      const { base, weights } = learn(examples.filter((_, n) => n % FOLDS !== fold), words.length, tag);
      for (const g of guesses) if (g.n % FOLDS === fold) g.likely = 1 / (1 + Math.exp(-examples[g.n]!.at.reduce((sum, j, q) => sum + weights[j]! * examples[g.n]!.value[q]!, base)));
    }
    guesses.sort((a, b) => b.likely - a.likely);
    for (const g of guesses) if (!g.tagged && g.likely >= 0.15) offers.set(known[g.n]!.id, [...(offers.get(known[g.n]!.id) ?? []), { tag, likely: g.likely }]);
    let best = { right: 0, wrong: 0, sure: 2 };
    let right = 0;
    guesses.forEach((g, n) => {
      if (g.tagged) right++;
      const edge = guesses.slice(Math.max(0, n - 9), n + 1);
      if (g.likely >= 0.5 && right >= 5 && right / (n + 1) >= RIGHT && edge.filter(x => x.tagged).length / edge.length >= RIGHT_AT_EDGE && g.likely > (guesses[n + 1]?.likely ?? 0)) best = { right, wrong: n + 1 - right, sure: g.likely };
    });
    const { base, weights } = learn(examples, words.length, tag);
    model.tags[tag] = {
      base: round(base), sure: round(best.sure), ...(never && { never }),
      // Only for tags common enough that never seeing them together means something.
      apart: learnable.filter(([t, n]) => t !== tag && Math.min(n, count) >= 20 && (n * count) / known.length >= 8 && known.filter(e => e.tags.includes(t) && e.tags.includes(tag)).length <= 0.05 * Math.min(n, count)).map(([t]) => t),
      // The rest change a guess by next to nothing, and this has to travel to a phone.
      words: Object.fromEntries(words.map((w, n) => [w, round(weights[n]!)] as const).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, KEPT)),
    };
    scores.push({ tag, count, ...best, missing: guesses.filter(g => g.likely >= best.sure && !g.tagged).map(g => known[g.n]!) });
  }
  // Only what the weights use has to travel to the phone.
  const used = new Set(Object.values(model.tags).flatMap(t => [...Object.keys(t.words), `f:${t.never}`]));
  model.foods = Object.fromEntries(Object.entries(foods).map(([name, groups]) => [name, groups.filter(g => used.has(`f:${g}`))] as const));
  const others = new Map([...offers].map(([id, list]) => [id, list.sort((a, b) => b.likely - a.likely).slice(0, 5).map(o => o.tag)] as const));
  return { model, scores, others };
}

const round = (n: number) => Math.round(n * 1000) / 1000;
