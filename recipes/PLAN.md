# Plan and progress

Goal, set by Josh on 2026-12-30: every saved link that contains a recipe has a finished recipe file on `/new`, faithful to its source and pleasant to cook from on a phone. Links that cannot be finished are listed in `held.json` with the reason. `bun run recipes progress` accounts for all 326.

Finished means it passes `check`, and an agent that did not write it has compared every step, amount and reader finding with the source.

## Rounds

| Round | Recipes | Audit | Notes |
|---|---|---|---|
| 0 | the first 22, brought up to the final format | 3 of 22: no wrong amount, temperature or time and no lost warning. Reader findings miscounted or overstated who said what in all three, so the rule was tightened, `recipes findings` was added, and every finding written so far is being compared again. | About 40,000 tokens a recipe to write and 30,000 to compare |
| 1 | the 16 tried-and-true, and 3 read live | after the findings are compared again | |

## Decisions, for later review

- **Existing site untouched.** `/new` is separate; replacing the site at `/` is left to Josh.
- **Damaged pages** are written with `incomplete`, which is shown before everything else, when there is still something useful to cook from. Otherwise they are held.
- **Page paragraph numbers are frozen,** because recipe files cite them.
- **Weights:** densities and piece weights come from USDA first, then published tables and labels, named in `weighed`. A weight in the recipe always wins.
- **Reader findings count people, not comments,** and separate those who tried something from those who only mentioned it.
- **Someone counts towards a finding only if their own comment says it.** Set after round 0's audit. The page works out how many people that is.
- **A contradiction on the page, or an ingredient it never uses, is pointed out at the step** as well as in `corrections`.
- **Whole steps can be optional,** and so can a later step's use of what they make.
