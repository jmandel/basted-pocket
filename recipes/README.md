# Recipe files

A file here is laid over what the scraper saved in `archive/`. The scraper never writes to this directory. Each file is named after its link: `recipes/<link id>.json`. The model is borrowed from snarked.com's Reci-pop: steps own their ingredients, and the shopping list is worked out from the steps.

```bash
bun run recipes todo                 # links with missing or odd recipe data; --all lists the rest too
bun run recipes source <id> --live   # what was saved, plus the page as it is now
bun run recipes check [id...]        # compare recipe files with their source
bun run generate                     # build the site; recipe pages are in dist/new
```

## Fixing one field

When the scraped recipe is good apart from its time, servings, title or description:

```json
{ "id": "<link id>", "patch": { "totalMinutes": 90 }, "corrections": ["<what was wrong, in one sentence>"] }
```

## Writing a whole recipe

`recipes` replaces the scraped recipe. A page with several recipes has several entries.

```json
{
  "id": "<link id>",
  "sourceHash": "<from recipes source>",
  "basis": "<site and date read, only when the archive did not have the recipe>",
  "corrections": ["<what was wrong with the scraped data; shown on the page>"],
  "recipes": [{
    "name": "<dish>",
    "yield": "Serves <n>",
    "steps": [
      { "id": "<verb-thing>", "part": "<component, for recipes with several>", "title": "<verb first>", "instruction": "<what to do>",
        "minutes": { "active": 2, "wait": 30 },
        "ingredients": [
          { "qty": "1/2 cup", "metric": "112 g", "item": "<food>", "note": "<preparation>", "optional": true },
          { "qty": "2", "item": "<food>", "or": [{ "qty": "1 cup", "item": "<other choice>" }] },
          { "from": "<id of an earlier step>" }
        ],
        "makes": "<name of what this step leaves you with, if a later step uses it>" },
      { "id": "<id>", "during": "<id of an earlier step that runs unattended>", "title": "...", "instruction": "..." }
    ]
  }]
}
```

Times and servings for the whole recipe come from the scraped data. Use `patch` if they are wrong or missing.

### Foods

`item` is a plain food name that `config/foods.json` knows. That file is where names are tied together: `kind` links fine sea salt to salt, `aka` holds other names, and `aisle`, `contains` (allergens) and `staple` serve shopping. Recipes stay readable, and searching or grouping by food needs no change to them. If a food is missing, add it there; use `kind` for a variety of something already listed.

### How to write the steps

The reader is cooking from a phone with messy hands and should never need to scroll back to the ingredient list.

1. A step is one job that ends somewhere you could pause: a bowl of something, a pan in the oven. Split a source step that holds several jobs, and join source steps that are one job.
2. The title says what the step does. Put a long wait in the title, so it is seen while planning.
3. Name the ingredients in the instruction, but leave their amounts to the list under it. Amounts in the list scale; amounts in the text do not.
4. When an ingredient is split between steps, give each step its own amount. They are added up for the shopping list.
5. Keep every temperature, time and sign of doneness from the source.
6. Use `during` only when the other step really is unattended: baking, simmering, chilling. Nobody chops onions while stirring a roux.
7. Reorder only so the recipe works when read straight through.
8. Add nothing the source does not say: no substitutions, tips or conversions of your own. `metric` is only for weights and volumes the source gives.
9. List salt, water and oil that a step measures, even if the source's own list leaves out the amount.
10. When the source runs several components' ingredients together, separate them with `part` and say so in `corrections`.
11. Write plain, short sentences in American spelling.

`check` fails when an amount, temperature or time from the source is missing, a food is unknown, or a step refers to something not made yet. It cannot tell whether a step reads well or an amount is in the wrong step.

## Writing many at once

Work in batches small enough to review, and settle the rules above on a few examples first.

1. **Pick** a batch of about 10 similar recipes from `recipes todo` or one source site. Mixed batches hide repeated mistakes.
2. **Write.** One agent per batch gets this file, two finished recipes as examples, and the output of `recipes source` for each link. It runs `check` until its files pass. It lists foods missing from `config/foods.json` instead of editing that file, so parallel batches do not collide.
3. **Merge foods.** One person or agent adds the new foods from every batch, joining duplicates such as "green onion" and "scallion".
4. **Compare.** A different agent, which did not write the recipe, reads each `dist/new/<id>.md` beside the original wording and looks for what `check` cannot see: an amount in the wrong step, a lost warning, a changed meaning, a step that cannot be followed on its own.
5. **Read** two or three pages from each batch yourself. When something is wrong in more than one, fix the rule here and rerun the batch rather than the file.

If a source cannot be read, leave the link without a file. Never fill gaps from memory.
