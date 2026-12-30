# Plan and progress

Goal, set by Josh on 2026-12-30: every saved link that contains a recipe has a finished recipe file on `/new`, faithful to its source and pleasant to cook from on a phone. Links that cannot be finished are listed in `held.json` with the reason. `bun run recipes progress` accounts for all 326.

Finished means it passes `check`, and an agent that did not write it has compared every step, amount and reader finding with the source.

## Rounds

| Round | Recipes | Audit | Notes |
|---|---|---|---|
| 0 | the first 22, brought up to the final format | 3 of 22: no wrong amount, temperature or time and no lost warning. Reader findings miscounted or overstated who said what in all three, so the rule was tightened, `recipes findings` was added, and every finding written so far is being compared again. | About 40,000 tokens a recipe to write and 30,000 to compare |
| 1 | the 16 tried-and-true, and 3 read live | 3 of 19: no wrong amount, temperature or time and no lost warning. Advice was counted as experience in two recipes, and an added food lacked an amount in two, so `check` now asks about both, and every finished file was gone over for them. | |
| 2 | 26 pages from the Guardian, Serious Eats and Epicurious, about 45 recipes | 3 of 26: clean, with four small faults, all fixed. | 57 saved pages had been cut off at 50,000 characters. Those that could be read again now give `live.N` paragraphs. |
| 3 | 27 from Epicurious, King Arthur, Food52, 101 Cookbooks, Bon Appétit, Maangchi and Ottolenghi | 3 of 27: no wrong amount, temperature or time and no lost warning. Findings cited one line of a comment that ran over several, so a finding can now cite all of a person's lines, and seven files were redone. | Three Maangchi pages whose saved copies had lost amounts were completed from the live pages. |
| 4 | 31 from smaller sites | 3 of 31: every amount, temperature and time right. One summary put the egg on the wrong side of the griddle, against our own steps, and two files had dropped the author’s taste and texture comparisons. Both are now rules, and the 84 finished files with text around the recipe were gone over for them. | Rows can link to another saved recipe that makes them. |
| 5 | the first 25 from New York Times Cooking | 3 of 25: steps clean. Part of a long comment, such as its verdict or its “but”, was missing from findings in all three, so `findings --by-comment` was added and rounds 1 and 5 were gone over with it. | |
| 6 | the next 25 from New York Times Cooking | 3 of 25: every amount, temperature and time right. One step said “stir in everything else” where only half goes in, so `check` now asks about that, and every finished file was gone over for it. | |
| 7 | the next 25 from New York Times Cooking | 3 of 25: no serious fault. Small losses remain in reader findings, such as a verdict or an “if”. | |
| 8 | the next 25 from New York Times Cooking | | |

## Decisions, for later review

- **Existing site untouched.** `/new` is separate; replacing the site at `/` is left to Josh.
- **Damaged pages** are written with `incomplete`, which is shown before everything else, when there is still something useful to cook from. Otherwise they are held.
- **Page paragraph numbers are frozen,** because recipe files cite them.
- **Weights:** densities and piece weights come from USDA first, then published tables and labels, named in `weighed`. A weight in the recipe always wins.
- **Reader findings count people, not comments,** and separate those who tried something from those who only mentioned it.
- **Someone counts towards a finding only if their own comment says it.** Set after round 0's audit. The page works out how many people that is.
- **A contradiction on the page, or an ingredient it never uses, is pointed out at the step** as well as in `corrections`.
- **Whole steps can be optional,** and so can a later step's use of what they make.
- **`buy`** says what to buy when the steps split one thing, such as a lemon that gives zest and juice.
- **A page revised since it was saved:** the saved recipe is kept whole, and an entry called "The page has changed" says what the page now does differently.
- **A site that refuses is left alone.** Maangchi's seafood soft tofu stew was refused twice, and Food52 and The Kitchn answered with refusals, so those rest on the saved copies.
- **When an audit finds only shades of a reader's comment missing,** the files it looked at are fixed and the writing goes on. A wrong fact, amount, time, warning or attribution still stops it. Set after round 7, when steps had been clean for four audits and each further pass over the comments found only smaller things.
