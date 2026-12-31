// Suggests tags for a recipe. The site build trains with this file and the phone app runs it, so both read a recipe the same way.
const tagStem = w => (w.length > 4 ? w.replace(/(?:(?<=[oxs]|ch|sh)es|(?<!s)s)$/, '') : w);
const tagSplit = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^\p{L}]+/u).filter(Boolean).map(tagStem);

/**
 * What a recipe has, each with its weight. `foods` gives the groups a food belongs to by its name, such as "udon": noodle, gluten.
 * Title, ingredient words and food groups count the same in all, however long the list of ingredients.
 */
function tagFeatures(foods, { title, ingredients, host }) {
  const phrases = list => list.flatMap((w, n) => (w.length < 3 ? [] : n ? [w, `${list[n - 1]} ${w}`] : [w]));
  const groups = [];
  const lines = ingredients.map(tagSplit);
  for (const line of lines) {
    const rest = [...line];
    // Longest names first, so "cream cheese" is not cream.
    for (let size = Math.min(4, rest.length); size; size--) {
      for (let at = 0; at + size <= rest.length; at++) {
        const name = rest.slice(at, at + size).join(' ');
        if (!Object.hasOwn(foods, name)) continue;
        groups.push(...foods[name]);
        rest.fill('', at, at + size);
      }
    }
  }
  const all = new Map();
  // The title says most, then the kinds of food, then single words of the ingredients.
  for (const [kind, list, share] of [['t:', phrases(tagSplit(title)), 2], ['i:', lines.flatMap(phrases), 1], ['f:', groups, 2]]) {
    const once = new Set(list);
    for (const w of once) all.set(kind + w, share / Math.sqrt(once.size));
  }
  return all.set('h:' + String(host).replace(/^www\./, ''), 0.5);
}

/** How likely each tag is, most likely first. `sure` marks those likely enough to tick without asking. A tag is left out when the recipe has what it rules out. */
function suggestTags(model, recipe) {
  const features = tagFeatures(model.foods, recipe);
  return Object.entries(model.tags).filter(([, { never }]) => !features.has(`f:${never}`)).map(([tag, { base, sure, words }]) => {
    let sum = base;
    for (const [w, value] of features) if (Object.hasOwn(words, w)) sum += words[w] * value;
    const likely = 1 / (1 + Math.exp(-sum));
    return { tag, likely, sure: likely >= sure };
  }).sort((a, b) => b.likely - a.likely).map((s, n, all) => (
    // Dinner and dessert hardly ever go together, so only the likelier of such a pair is ticked.
    s.sure && all.slice(0, n).some(o => o.sure && model.tags[s.tag].apart.includes(o.tag)) ? { ...s, sure: false } : s
  ));
}
