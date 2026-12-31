---
name: write-recipes
description: Catch up on Basted Pocket links that have no finished recipe file yet. Finds what is new, writes each recipe by reading its source, has a second agent compare it, and publishes it. Use when links were added, when asked to abstract, structure, write or finish recipes, or when `bun run recipes progress` shows links to do.
---

# Write recipes for new links

Every link that holds a recipe gets a file, `recipes/<id>.json`, written by an agent that read the source. A script never writes one. Until it has a file, a link shows its page's own text on the site, so nothing is broken by waiting, and nothing is worth hurrying.

This page is the order of work. The rules are in the files it names; read them, because this page does not repeat them:

- `recipes/README.md`: the format, foods, reader notes, what `check` can and cannot see
- `recipes/STYLE.md`: how our wording differs from the source's
- `recipes/ROLES.md`: the briefs for the writer, the rereader and the auditor
- `recipes/PLAN.md`: what was done before, and the decisions that still hold

## 1. See what there is to do

```bash
git pull --rebase origin main                    # the build and the phone app push to main too
bun run recipes progress --left --unread
```

- **To do:** no file yet. Each line gives the id, site, title, and how many ingredients, steps and comments were saved.
- **Written but not compared:** needs step 4 only.
- **"Held, but its recipe has been saved since":** a page that could not be read before has arrived, usually from the phone app. Take the id out of `recipes/held.json` and treat it as to do.

Nothing listed means you are done. Say so.

## 2. Make sure each has a source

`bun run recipes source <id>` prints everything saved for a link. Which case is it?

| What was saved | What to do |
|---|---|
| Ingredients and steps | Write it. |
| Text, but no recipe data, or data with parts missing | `source <id> --live` reads the page again and keeps it in `recipes/sources/`. If the site refuses, `source <id> --saved` numbers the text that was saved. |
| Nothing, or an error in `archive/<id>/data.json` | Hold it, with the reason. If the site refused (New York Times Cooking answers the build with 403), ask the user to share the link from the Android app, which reads the page on the phone, or for a copy of the page saved in Chrome as `.mht`: `bun run from-copy <file>` takes the recipe out of it. Never commit such a file; it also shows the person's account and what they looked at. |
| No recipe on the page: an article, a list of links, a video | Hold it, with the reason. |
| A main amount or step is missing | Write what there is and set `incomplete`. |

Before holding a link or calling a recipe incomplete, look further than the page:

- **The Wayback Machine** often has a whole copy. Put its text in `recipes/sources/<id>.json` as `source --live` would, with the archive address as `url`. Ask it for one page every few seconds, and stop when it answers 429.
- **A video's description** often has the recipe written out.
- **New York Times tips** are not in the recipe data the build reads. They are on the page, and in the `tips` of its embedded data.
- **The page may never have had it.** An older copy, or a comment asking for the missing amount, tells you. Then say that the page leaves it out, not that the copy lost it.

To hold a link, add it to `recipes/held.json` with one plain sentence. The page shows that sentence to the reader.

Do not get around a site that refuses, and do not fill a gap from memory, from another recipe, or from what is usual.

Never replace `archive/<id>/data.json` of a link that has a recipe file. The file cites its paragraphs by number.

## 3. Write

For one to three recipes, write them yourself with the Writer brief. For more, give each writing agent a batch of about 10 from one site. An agent's prompt needs only this:

> Work in `<repo>`. Read `recipes/README.md`, `recipes/STYLE.md` and `recipes/ROLES.md` in full, then two finished recipes from the same site: `<id>`, `<id>`. You are a Writer. Your ids: `<ids>`.

Pick the two examples from ids in `recipes/reread.json`.

Writers list foods the catalog lacks and do not edit it, because agents working at the same time would overwrite each other. Collect the lists and add them once, in a file outside the repository:

```bash
bun run recipes add-foods <file.json>
```

It never changes what an entry already says, and writes nothing if a name would mean two foods. Look up densities and piece weights as README's "Foods" describes, and name the source in `weighed`. With no good source, leave the weight out: the page then shows no grams, which is better than a wrong number.

## 4. Have someone else compare it

A different agent, one that did not write the file, takes the Rereader brief for each one. If you wrote it yourself, start an agent for this. Do not tell it what you were unsure about until it has reported.

This step finds what `check` cannot: a lost warning, a changed meaning, a reader credited with something they did not say. When it calls a file finished:

```bash
bun run recipes check <id...>      # read the output, including the questions, before going on
bun run recipes compared <id...>   # refuses files that do not pass
```

## 5. Look at the pages

```bash
bun run recipes check              # every file, not only the new ones
bun test scripts/site
bun run scripts/generateSite.ts
```

Open two or three of the new pages from `dist/` at phone width, about 412 px. Is each step possible to follow without scrolling back? Do 2× and grams read sensibly? Is anything shown as loose text? `bun run recipes misfits` shows what writers could not say cleanly.

For a batch of 10 or more, also have a fresh agent audit three finished recipes, chosen at random, with the Auditor brief. A wrong amount, temperature or time, a lost warning, or the same mistake twice means: stop, fix the rule or the checker, and go over the files it affects.

## 6. Publish

Commit the recipe files together with `config/foods.json`, `held.json`, `reread.json` and any `recipes/sources/`. Then:

```bash
git pull --rebase origin main && git push origin main
```

If a check failed, do not commit until it passes. The push builds the site; confirm the build succeeded, and that `https://joshuamandel.com/basted-pocket/index.json` has `"stepIngredients": true` for the new ids.

Add a line to the table in `recipes/PLAN.md` for a batch of 10 or more, and a line under its decisions for any choice someone may want to revisit. A single recipe needs neither.

Report in a few lines: what was finished, with links; what is held and why; what the user could do about it.
