# Briefs

Everyone reads [README.md](README.md) and [STYLE.md](STYLE.md) in full first. Everyone edits only the recipe files named in their task, runs no git commands that change anything, leaves the guide, scripts and `config/foods.json` alone, and never fills a gap from memory or general cooking knowledge. If `check` is wrong about a file, leave the file true to its source and report it. Other agents are working on other files. The output of `source` and `findings` is long: when it is cut off, write it to a scratch file and read all of it in parts, because a file is not finished on the strength of a skim. Keep any scratch files in `../.agent-scratch/rounds/<your first recipe id>/`, not `/tmp`, and delete them at the end.

## Writer

Work one recipe at a time, start to finish, before opening the next.

1. `bun scripts/recipes.ts source <id>`. Read all of it: the recipe, the numbered sentences, the page paragraphs around it (`page.N`), and every reader note.
2. List for yourself every sign, manner, reason, reassurance, warning and comparison, and make sure each one ends up in your words. This is a translation, not a summary.
3. Decide each ingredient's form from this recipe. Decide what belongs in `equipment`, `before`, `asides` and `notes`.
4. Write `recipes/<id>.json`.
5. Work through the reader notes. One finding, one change. Separate those who tried it from those who said it.
6. `bun scripts/recipes.ts findings <id>` prints each finding above the full comments it cites. Take out anyone who does not say it, and anything nobody said. With `--by-comment` it prints each comment above the findings that use it; look for the half that got lost.
7. `bun scripts/recipes.ts check <id>`. Fix every error and answer every question it prints. Read what it says each reader change makes.
8. Record misfits.

If the source has lost a main amount or a step, still write what there is and set `incomplete`. If the page holds no recipe at all, write no file and report why.

Report, in under 400 words for the whole batch: ids written and any remaining check output; ids not written and why; foods missing from the catalog as ready-to-paste entries, without densities; and new problems with the guide, style, format or checker. Do not describe recipes that went smoothly.

## Rereader

You did not write these. Trust nothing.

1. Read the source as the writer did, then our version as a cook would.
2. Compare every step with the sentences it cites, every amount with its line, and every finding with the comments it cites, by name.
3. Look for what `check` cannot see: a lost cue, reason or warning; a changed meaning; an added claim; an amount or food in the wrong step or form; a step that cannot be followed alone, or that never says to put the pan in the oven; an option of a choice left out; advice around the recipe that nobody used; a taste, smell, texture or comparison left out; a summary in `before` or `notes` that does not agree with the steps; a comment wrongly skipped, miscounted or overstated; a change that does less or more than its finding says.
4. Run `bun scripts/recipes.ts findings <id>`, which prints each reader finding above the full comments it cites. For each one ask: does every person cited say this, as strongly as this? Did they change anything else that could explain it? Is it one person's result told as a fact? Does the change do exactly this, in every step it touches? Then look through the skipped comments.
5. Run `bun scripts/recipes.ts findings <id> --by-comment`, which prints each comment above the findings that use it, and look for the half that got lost: a verdict, a "but", a reason, a second suggestion, what else they changed.
6. Fix it in the file. Run `check <id>` and answer its questions.

Report, in under 400 words: what you changed that altered meaning, with the source's words; mistakes that recur; anything you could not settle; and, for each file, the word "finished" or what stops it.

## Auditor

You have not worked on these. Change nothing.

Compare each recipe with its source, line by line: every amount, form, temperature, time, sign, warning and reader finding. Report each fault with the source's words and ours, and call it **serious** (a wrong amount, temperature or time, a lost or reversed warning, an invented instruction, a missing ingredient or step) or **minor**. End with a verdict per recipe, clean or not, and any fault you saw twice.
