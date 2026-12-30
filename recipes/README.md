# Recipe files

Each file here is laid over what the scraper saved in `archive/`. The scraper never writes to this directory. A file is named after its link: `recipes/<link id>.json`.

```bash
bun run recipes todo                 # links with missing or odd recipe data
bun run recipes source <id> --live   # what was saved, plus the page as it is now
bun run recipes check                # compare every recipe file with its source
bun run generate                     # build the site; recipe pages are in dist/new
```

## Fixing one field

Use this when the scraped recipe is good apart from its time, servings, title or description.

```json
{ "id": "<link id>", "patch": { "totalMinutes": 90 }, "corrections": ["<what was wrong, in one sentence>"] }
```

## Writing a whole recipe

`recipes` replaces the scraped recipe. Field names follow snarked.com's `recipe.json` where the two overlap (`qty`, `item`, `note`, `title`, `instruction`, `makes`).

- `ingredients` is the shopping list. Each entry has an `id`, `qty`, `item`, and optionally `metric`, `note`, `group` and `optional`.
- `steps` are read top to bottom. `uses` names ingredients by `id`; `from` names things made in earlier steps.
- `sourceHash` comes from `recipes source`. `check` reports the file if the scraped recipe later changes.
- `basis` says where the content came from when the archive did not have the recipe.
- `corrections` says what was wrong with the scraped data. It is shown on the page.

### How to write the steps

The reader is cooking from a phone with messy hands and should never need to scroll back to the ingredient list.

1. A step is one job that ends somewhere you could pause: a bowl of something, a pan in the oven. Split a source step that contains several jobs, and join source steps that are one job.
2. The title says what the step does. Put a long wait in the title, so it is seen while planning.
3. Name the ingredients in the instruction, but leave their amounts to the list under it. Amounts in the list scale; amounts in the text do not.
4. When an ingredient is divided, give each step its own `qty`. Never write "remaining" without an amount.
5. Keep every temperature, time and sign of doneness from the source.
6. If something should happen while something else cooks, say so at the start of the title.
7. Reorder only so the recipe works when read straight through.
8. Add nothing the source does not say: no substitutions, tips or conversions of your own. `metric` is only for weights the source gives.
9. List salt, water and oil that a step measures, even if the source's list leaves out the amount.
10. If the source merges the lists for several parts, separate them with `group` and say so in `corrections`.
11. Write plain, short sentences in American spelling.

`check` fails if an ingredient is never used, a divided ingredient has no amount in a step, or an amount, temperature or time from the source is missing. It cannot tell whether a step reads well or an amount is in the wrong step, so read the finished page next to the original wording.
