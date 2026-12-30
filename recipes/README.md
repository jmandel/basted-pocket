# Recipe files

A file here is laid over what the scraper saved in `archive/`. The scraper never writes to this directory. Each file is named after its link: `recipes/<link id>.json`. As on snarked.com, steps own their ingredients, and the shopping list is added up from the steps.

The format aims for three things: someone can cook from a phone without scrolling back, amounts scale and convert almost perfectly, and recipes can be searched and grouped by food.

Every recipe is written by reading its source. Scripts check the result; they never write it.

```bash
bun run recipes todo                 # links with missing or odd recipe data; --all lists the rest too
bun run recipes source <id>          # everything the scraper saved for a link
bun run recipes source <id> --live   # also reads the page now, and keeps it in recipes/sources/
bun run recipes check [id...]        # compare recipe files with their source
bun run recipes foods                # saved ingredient lines that name no food in the catalog
bun run recipes weights              # which amounts can be turned into grams
bun run recipes misfits              # what the format could not say cleanly, from every file
bun run generate                     # build the site; recipe pages are in dist/new
```

## Format

```json
{
  "id": "<link id>",
  "sourceHash": "<from recipes source>",
  "corrections": ["<something wrong in the source, and what was done about it>"],
  "recipes": [{
    "name": "<dish>",
    "yield": "Serves <n>",
    "totalMinutes": 90,
    "steps": [
      { "id": "<verb-thing>", "part": "<component>", "title": "<verb first>", "instruction": "<what to do>",
        "minutes": { "active": 2, "wait": 30 },
        "ingredients": [
          { "qty": "1/2 cup", "also": "112 g", "item": "<food>", "note": "<preparation>" },
          { "item": "<food>", "note": "to taste" },
          { "or": [{ "qty": "1 cup", "item": "<food>" }, { "qty": "2 cups", "item": "<other food>" }] },
          { "from": "<something made earlier>", "qty": "half" }
        ],
        "makes": "<what this leaves you with>" },
      { "id": "<id>", "during": "<id of an earlier step>", "title": "...", "instruction": "..." }
    ],
    "notes": ["<storage or make-ahead advice from the source>"]
  }]
}
```

- **Only one or two things wrong?** Leave out `recipes` and give just `title`, `description`, `totalMinutes` or `yield` beside `id`.
- **`totalMinutes` and `yield`** are the source's. Leave them out if it gives none. Never add up the steps.
- **`minutes`** holds only times the source states, using the low end of a range. `wait` means you can walk away.
- **`part`** names a component with its own ingredients, such as a sauce. It is never a stage of the day.
- **`makes`** names what a later step will use, and can be a list: `["cooked chicken", "chicken stock"]`. `from` uses those names.
- **`basis`** is the site and date, when the content came from the live page: `"maangchi.com, read on 2026-12-30"`. If the live page has changed, use it and say so in `corrections`.
- **`description`** is only for a page whose own description is missing or broken.

### Ingredients

- **`qty`** is the first amount the source gives, with its unit spelled out, even when that is metric. Package sizes stay inside it: `"1 (15-ounce) can"`. Sizes and counted units too: `"2 large"`, `"3 cloves"`.
- **`also`** is the same amount said another way by the source: `"112 g"`, `"about 6 pounds"`, or a list of several. Never put a weight or volume in `note`.
- **`fixed`: true** marks an amount that does not change with the servings, such as frying oil that fills the pot halfway.
- **Amounts are read by the site**, which scales them and will convert them: a number or range, a size if any, and a unit if any. `check` rejects anything else. Never convert one yourself. If a number in a sentence ought to scale, reword it into the list, or record a misfit.
- **No amount?** Leave `qty` out and say what it is for in `note`: "to taste", "for serving". Salt and pepper are two rows.
- **`item`** is what you would buy, by a name `config/foods.json` knows. Everything else goes in `note`: hot, softened, chopped, canned or dried.
- **Split between steps?** Give each step its own amount, in the step's own unit. "Half" and "the remaining 3 tablespoons" are fine to work out.
- **Water, salt and oil** that a step measures are rows too, even if the source's list leaves them out.

### Either/or

- Use `or` when the source offers **different foods**. Write out every option in full, in the source's order; none of them is the main one. The page names the row after what the options have in common, and shows the amount once if they agree.
- If one option takes two foods together, make that option a list: garlic paste, or garlic *and* ginger is `"or": [{...paste}, [{...garlic}, {...ginger}]]`.
- The **same food** in another state is a `note`: "fresh or frozen", "or 4 small".
- **"Such as" and "or other"** are not choices. `item` is the kind the source names, "neutral oil", and the examples go in `note`.

## How to write the steps

The reader is cooking from a phone with messy hands and should never need to scroll back to the ingredient list.

1. A step is one job that ends somewhere you could pause: a bowl of something, a pan in the oven. Split a source step that holds several jobs, and join source steps that are one job. Advice about a job belongs inside that job's step.
2. The title says what the step does. Put a long wait in the title, so it is seen while planning.
3. Name the ingredients, or say "everything except the oil", but leave the amounts to the list. Amounts in the list scale; amounts in the text do not.
4. Say every action, even an obvious one, such as pouring the batter into the pan.
5. Keep every temperature, time and sign of doneness from the source.
6. Use `during` only when the earlier step runs unattended and everything needed is ready.
7. Reorder only so the recipe works when read straight through.
8. Add nothing the source does not say: no substitutions, tips or conversions.
9. If the source contradicts itself, keep what it says and explain in `corrections`. Running several components' ingredients together is normal and needs no correction.
10. Refer to another step by its title, never its number.
11. Plain, short sentences, in American spelling and American food names. `aka` in the catalog holds the others.

## When something does not fit

Write the best honest version, and record what was lost in `misfits`, beside `recipes`:

```json
"misfits": [{ "source": "<the source's words>", "problem": "<what the format cannot say>", "did": "<what you wrote instead>" }]
```

Record it whenever you had to bend something: an amount left in a sentence, a note doing a field's job, a rule here that gave no answer or a bad one. A small awkwardness counts. Misfits are not published. After each round they are read together, the format or these rules are changed where several agree, and the recipes that recorded them are revised and the entries removed.

## Foods

`config/foods.json` says what each food is, apart from how a recipe words it. `kind` ties varieties together: kosher salt and fine salt are kinds of salt. `aka` holds other names, and `aisle`, `contains` (allergens) and `staple` serve shopping. Parts get their own entry with a `kind`: lemon juice is a kind of lemon, egg yolk a kind of egg. Avoid a name that means two things: "coriander" is a leaf in Britain and a seed in America.

Two reference tables in the same file turn amounts into weights:

- **`density`** is grams per milliliter, by form when that matters: `{ "chopped": 0.68, "sliced": 0.49 }`.
- **`weights`** is grams for one, by size or by the unit recipes count in: `{ "medium": 110, "large": 150 }`, `{ "clove": 3 }`. Put the usual one first.
- **`weighed`** says where they come from, such as `"USDA 170000"`, the food's number in USDA FoodData Central. A US cup is 236.588 ml.

A weight the recipe itself gives always wins over the tables. Varieties use their broader food's numbers unless they have their own.

## What `check` can and cannot see

It ties each source ingredient to its own food and amount, and compares every measured amount, temperature and time in both directions, so it catches things lost, changed or made up. It lists foods the catalog lacks without failing the file. It cannot see an ingredient in the wrong step, a lost warning, or a step that is hard to follow. If it is wrong about a file, leave the file true to its source and report it. Never bend a recipe to pass.

## Writing many

1. **Foods first.** Build the catalog from the saved ingredient lines before writing recipes, so names are settled once.
2. **Write.** One agent takes about 10 recipes from one source site, reads this file and two finished examples, and writes each recipe from `recipes source`. It lists foods the catalog lacks instead of adding them.
3. **Reread.** A different agent reads each finished page beside its source, looking for what `check` cannot see. It fixes the file and adds any misfit the writer did not record.
4. **Improve.** Read `recipes misfits` and two or three pages from the batch. Change the format or a rule where it falls short, revise the recipes affected, and only then start the next batch.

If a source cannot be read, leave the link without a file. Never fill gaps from memory.

## Planned

- **Units:** a switch between cups and grams, using the tables below. `recipes weights` shows how many amounts can be converted.
- **Counts in sentences:** numbers that should scale but sit in the instruction, such as "divide into 16 pieces". See `recipes misfits`.
