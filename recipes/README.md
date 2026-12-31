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
bun run recipes findings <id>        # each reader finding beside the comments it cites
bun run recipes add-foods <file>     # put new foods into config/foods.json
bun run recipes compared <id...>     # record that a second agent has compared these files
bun run recipes progress --left      # links that still need a file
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
    "equipment": [{ "item": "<tool>", "qty": "1", "grows": true }],
    "before": [{ "text": "<advice to read first>", "source": ["intro.2"] }],
    "steps": [
      { "id": "<verb-thing>", "part": "<component>", "title": "<verb first>", "instruction": "<what to do>",
        "minutes": { "active": 2, "wait": 30 },
        "ingredients": [
          { "qty": "1/2 cup", "also": "112 g", "item": "<food>", "note": "<preparation>" },
          { "item": "<food>", "note": "to taste" },
          { "or": [{ "qty": "1 cup", "item": "<food>" }, { "qty": "2 cups", "item": "<other food>" }] },
          { "from": "<something made earlier>", "qty": "half" }
        ],
        "asides": [{ "kind": "careful", "text": "<a danger or common mistake>" }],
        "makes": "<what this leaves you with>",
        "source": ["2.1", "2.2"] },
      { "id": "<id>", "during": "<id of an earlier step>", "title": "...", "instruction": "..." }
    ],
    "notes": [{ "title": "Storing", "text": "<storage or make-ahead advice from the source>", "source": ["6.2"] }]
  }]
}
```

- **Only one or two things wrong?** Leave out `recipes` and give just `title`, `description`, `totalMinutes` or `yield` beside `id`.
- **`totalMinutes` and `yield`** are the source's. Leave them out if it gives none. Never add up the steps.
- **`minutes`** holds only times the source states, using the low end of a range. `wait` means you can walk away, and is `"until ready"` when the source gives a sign but no time, such as a rise "until doubled", or `"overnight"`. Add `"atLeast": true` for a minimum, and `"per": "side"` (or "batch", "pancake") when the time is not for the whole step. Anything under a minute is 1. If only part of the step is timed, leave `minutes` out and let the words say it.
- **`equipment`** lists what a cook needs to know about before starting: particular pans, a thermometer, a stand mixer, racks. Leave out bowls, knives and spoons. `{ "item": "9-inch springform pan", "qty": "1", "grows": true }` says that a double recipe takes two; leave `grows` out for things you need one of regardless.
- **`before`** is advice for the whole recipe that is no use afterwards: how far ahead to start, which ingredient makes or breaks it, a tip that covers several steps. It has the same shape as `notes`, and is shown first. Keep it to what changes how someone would go about it.
- **`part`** names a component with its own ingredients, such as a sauce, or the putting together at the end: "To serve". It is never a time of day. Every step after the first `part` needs one, or it falls under the heading above it.
- **`optional`: true** on a step says the whole step can be skipped, such as an extra topping. Its ingredients are optional too, each marked so, and so is a later `from` row that uses what it makes.
- **`asides`** hold what is not simply the next thing to do, and each kind has its own look: `or` is another way to do this step (boil them, or fry them), `repeat` is work that goes round until something runs out (roll a few, fold a few), `careful` is a danger or a mistake people make, and `know` is anything else worth knowing right here. Ordinary signs and reasons stay in the instruction. Use an aside when it would otherwise interrupt the action or be missed. When the page contradicts itself, or never says when to use something it lists, a `know` aside at the step where it matters says so, besides `corrections`, as a fact about the page ("The page gives 425°F and 240°C, which are not the same"); do not pick a winner. Everything on the page has a place: nothing is left as loose text.
- **`makes`** names what a later step will use, and can be a list: `["cooked chicken", "chicken stock"]`. `from` uses those names. Name it for what it is ("dressing", "cooked aromatics") more than for one ingredient, so it still fits when a reader swaps that ingredient.
- **`source`** lists the source sentences a step carries, by the numbers `recipes source` prints under `sentences`: `"3.2"` is the second sentence of step 3. Every sentence belongs to a step or a note, and one that covers two jobs can belong to both. The page's introduction is numbered `"intro.2"`, and the paragraphs around the recipe, such as tips, questions and storage advice, `"page.12"` (its second sentence is `"page.12.2"`). `"live.12"` is a paragraph that the saved copy had cut off, numbered the same way. `"line.3"` is the third saved ingredient line, for a line that holds advice such as "soaked overnight". Use both where they hold advice. The page shows these words when a reader switches to the original, so list them in reading order. `check` compares every amount, time and temperature in the step with the sentences it cites. On a page read live, ingredient lines are numbered too: cite them in the step that uses them.
- **`title`** on `before` and `notes` is a word or three: "Make ahead", "Storing", "Black limes". Give every entry one.
- **What it is like** is worth keeping: how the author says it tastes, smells and feels, and what they compare it to ("almost like mousse"), go in a note called "What to expect", or in the step where the cook meets them.
- **A summary in `before` or `notes` has to agree with the steps.** Check it against them last, since it is where a wrong "other side" or "first" slips in.
- **`notes`** holds what helps but is not a step: storage, make-ahead, what something is and where to buy it, another way to do it, and what to serve with it. An answer the author gave in the comments is a reader finding that names the author.
- **`basis`** is the site and date, when the content came from the live page, which `source --live` has to keep: `"maangchi.com, read on 2026-12-30"`. If the saved recipe was broken, use the live page and say so in `corrections`. If the saved recipe is whole and the page has since been revised, keep the saved one, and say in a `before` or `notes` entry titled "The page has changed" what it now does differently.
  When a site refuses to be read again but its page was saved without recipe data, `source <id> --saved` numbers the saved text the same way, and `basis` says `"theguardian.com, saved on 2025-05-23"`.
  Leave `basis` out when the recipe itself was saved and only some advice or comments come from the live page.
- **`description`** is only for a page whose own description is missing or broken.

### Ingredients

- **`qty`** is the first amount the source gives, even when it is metric: `"1 1/2 cups"`, `"180 g"`, `"2 to 3 tablespoons"`, `"2 large"`, `"3 cloves"`, `"1 pinch"`. US units are spelled out; metric ones are `g`, `kg`, `ml`, `liters`, `cm`. A package size stays inside: `"1 (15-ounce) can"`.
- **`also`** is the same amount said another way by the source: `"112 g"`, `"about 6 pounds"`, `"4 small"` for "2 large tomatoes or 4 small", or a list of several. No amount ever goes in `note`.
- **`fixed`: true** marks an amount that does not change with the servings, such as frying oil that fills the pot halfway.
- **Amounts are read by the site**, which scales them and turns them into grams. `check` rejects one it cannot read. Never convert one yourself; if the site lacks a unit, report it.
- **`full`** is the id of another saved link that has the whole recipe, for an `incomplete` one.
- **`incomplete`** says what a cook would be missing when the saved page lost a main amount, or a step. It is shown before everything else. Lost amounts are also said plainly in place: "amount not saved" in the `note`, and in `corrections` what is missing and that the original has it.
- **No amount?** Leave `qty` out and say what it is for in `note`: "to taste", "for serving". Salt and pepper are two rows, and pepper beside salt is black pepper. A rule such as "for table salt, use half as much by volume" goes in the note as a rule, not worked out.
- **`item`** is what you would buy, by a name `config/foods.json` knows. Forms you would buy separately are separate foods: dried and canned chickpeas, fresh and dried dill. What you do to it goes in `note`, and how it is cut or packed uses these words, because they change what a cup weighs: chopped, sliced, diced, grated, shredded, crumbled, mashed, packed, sifted, melted, cooked, whole, leaves. "Minced" and "diced" are read as chopped, and "torn" as leaves.
- **`recipe`** on a row is the id of another saved link that makes it: `{ "item": "matcha shokupan dough", "recipe": "870e84c8a8c4a88c" }`. The page links to it.
- **One thing, several rows?** When a lime gives zest, juice and wedges, or five eggs are used as two whole and three yolks, the steps list what they use, each with its own amount, and the recipe says what to buy: `"buy": [{ "qty": "2", "item": "lime", "note": "{1} juiced, {1} cut into wedges", "gives": ["lime juice", "lime"] }]`. `gives` names the rows as the steps do. The list at the top then has 2 limes in place of those rows, so notes such as "from 1 lime" are not needed. Add `"part"` when only the rows of one part come from it. Use it only when the source says how many.
- **Split between steps?** Give each step its own amount, in the step's own unit. "Half" and "the remaining 3 tablespoons" are fine to work out. The words have to say it too, "half of the halvah", because someone who measured from the list at the top has all of it in front of them; "stir in everything else" would use it up.
- **What only a step mentions** is a row too: measured water, salt and oil, flour for the board, the kimchi to serve with it.

### Either/or

- Use `or` when the source offers **different foods**. Write out every option in full, in the source's order; none of them is the main one. The page names the row after what the options have in common, and shows the amount once if they agree.
- **One amount for several foods together** is `"mix"` beside `or`: `"all"` for "1 cup mixed parsley, dill and mint", `"any"` for "herb sprigs, in any combination" or "parsley or basil, or a mix". Each option has the whole amount, and the page shows it once.
- **A swap named only in the introduction** is an `or` when it directly replaces one ingredient ("linguine will do for the reshteh"), with "amount not given". A loose list of ideas goes in a note called "Make it your own".
- If one option takes two foods together, make that option a list: garlic paste, or garlic *and* ginger is `"or": [{...paste}, [{...garlic}, {...ginger}]]`.
- The **same food** in another state is a `note` when the catalog has one food for it, and an `or` when it has two (fresh and frozen peas). When each state has its own amount, such as 1 cup of rice or 3 cups cooked, use `or` with the state in each option's `note`. In another size or count it is `also`.
- **Alternatives in one ingredient line share its amount:** "1/4 cup sesame seeds (or tahini)" is 1/4 cup of either. **A fallback named somewhere else, with no amount of its own,** gets none: put "amount not given" in its `note`, never the main one's amount.
- **"Such as" and "or other"** are not choices. `item` is the kind the source names, "neutral oil", and the examples go in `note`. "Kale or any hearty cooking greens" is kale, with "or other hearty cooking greens" in the note. When the options cannot share an amount (10 rice cakes, or pasta, or steamed rice), the others are "amount not given".

## How to split the steps

The reader is cooking from a phone with messy hands and should never need to scroll back to the ingredient list. How the words should sound is in [STYLE.md](STYLE.md); read it too.

1. A step is one job that ends somewhere you could pause: a bowl of something, a pan in the oven. Split a source step that holds several jobs, and join source steps that are one job. Advice about a job belongs inside that job's step.
2. The title says what the step does. Put a long wait in the title, so it is seen while planning.
3. Name the ingredients, or say "everything except the oil", but leave the amounts to the list.
4. Mark a number that has to stay in a title, instruction or note. `{16} pieces` and `{1 1/2 cups}` scale with the recipe. `{=1 tablespoon} at a time` and `{=10 g} each` do not. Only you can tell which it is. Times, temperatures and lengths need no mark.
5. Write a temperature once, as `425°F`, or `425°F (220°C)` when the source gives both. Fan and gas settings can be left out; the original wording keeps them.
6. Use `during` when the earlier step runs unattended and everything needed is ready, even if the source tells them in order. If the source has a reason for the order, keep it.
7. When a job repeats in batches, write one step for one batch and say how many there are and what to do between them. Never "same as above": write the method out.
8. Reorder only so the recipe works when read straight through.
9. If the source contradicts itself, keep what it says and explain in `corrections`. Running several components' ingredients together is normal and needs no correction.
10. Refer to another step by its title, never its number.

## When something does not fit

Write the best honest version, and record what was lost in `misfits`, beside `recipes`:

```json
"misfits": [{ "source": "<the source's words>", "problem": "<what the format cannot say>", "did": "<what you wrote instead>" }]
```

Record it whenever you had to bend something: an amount left in a sentence, a note doing a field's job, a rule here that gave no answer or a bad one. A small awkwardness counts. Misfits are not published. After each round they are read together, the format or these rules are changed where several agree, and the recipes that recorded them are revised and the entries removed.

## Reader notes

216 saved recipes carry comments from people who cooked them. Read every one and pass on whatever a cook would want to know before starting. There is no target number: some recipes yield nothing, some yield dozens. One careful observation counts as much as a point ten people make.

```json
"readers": [
  { "says": "<what they found, in house style>", "tried": [11, 9], "said": [4], "against": [22],
    "change": [{ "step": "<step id>", "replace": ["<words in our instruction>", "<new words>"] }] }
],
"readersSkipped": [5, 10]
```

- **`tried`** is people who did it, **`said`** people who only suggested, planned or asked about it, passed on a fact, or told others what to do ("Air fry for 8 minutes at 400") without saying they had done it, and **`against`** people who did it and disagree. Doing it another way is not disagreeing. Someone who cooked it and says what went wrong is `tried`, even when their fix is only a plan; the words say which part they did and which they "would" do. The page counts the people, by name, so two comments by one person count once. Someone belongs in a list only if their own comment says what the finding says. "A bit high in sodium but tasty" is not "very salty", and asking a question is not saying anything. The page adds the number of people itself, so write "readers" or "several" and not "five readers"; naming one, two or three to tell them apart is fine.
- On most pages read live, comments have no numbers of their own (use the numbers when `source` prints them). Cite their lines, and put the lines of one person's comment that the finding draws on in a list of their own, because each entry is counted as one person: `"tried": ["212.1", ["live.43", "live.44"]]`. Several findings from one person say so ("the same reader").

- **Worth passing on:** what went wrong and why; timing and doneness that differed; a technique that helped; a swap that worked or failed; amounts people changed and how it turned out; where to find or how to replace something hard to buy; what the recipe leaves unclear; make-ahead, storage and doubling; what to serve with it.
- **Not worth passing on:** praise or dislike with no reason, jokes, questions nobody answered. A reason makes a dislike useful: "too sweet" is a finding.
- **Disagreement is a finding.** Say both sides and cite both. Never average them or pick the winner.
- **Say how sure it is** in plain words: one reader, several. Say when they had not tried it.
- **Keep it theirs.** Report what they did and found, in words as strong or as mild as their own, with the reason they gave. "Fun to follow" is not "easy to follow", "varies" is not "different every time", and "didn't have any" is not "ran short". Do not turn one kitchen's result into a rule ("one reader used sunflower oil and liked it", not "sunflower oil works"), promise an outcome, or add your own advice or reason. If someone was answering a question, say what was asked. Only some of a page's comments were saved, so never say that nobody answered; say "no answer was saved" if it matters. If they changed something else that could explain the result, say that too.
- **Whoever is cited is in the words.** If a comment adds nothing the finding says, do not cite it there.
- **One finding, one change.** If two readers did different things, write two findings. A change has to do everything its finding says, in every step it touches, take away an aside that no longer applies, and keep the signs and warnings of the sentence it replaces.
- **The same thing at many settings** (eight readers baking at five temperatures) is one finding that sets them out together, with who found what. Give a separate, tickable finding only to a setting that several people used or that comes with a clear result.
- **Every note is accounted for,** cited by a finding or listed in `readersSkipped`, so leaving something out is a decision and not an oversight.
- **`change`** is there when a finding could be applied to the recipe, so a reader can tick it. It is a list, and each entry does one thing. It names the step and says exactly what to do: `replace` words wherever the step has them, in the instruction, title and asides (all of an aside with `""` removes it), `set` fields on an ingredient (`"item": "sour cream", "set": { "item": "Greek yogurt" }`), `add` one, or `remove` one, as `true`. It can also give the step new `minutes` (`null` when the reader gave no time) or a new name for what it `makes` (then `replace` or re-add the row that uses it), put a new step after it with `addStep` (`"step": "start"` puts it first), or drop it (`{ "step": "chill", "removeStep": true }`), and `{ "recipe": { "yield": "...", "totalMinutes": 60 } }` changes the whole recipe's; it can also hold a whole new `equipment` or `buy` list, when the change needs another pan or a second lemon. Copy the entries that stay exactly; when several changes are ticked, what each adds and takes away is put together. To replace an either/or, remove it by the name of any option and add the new row. Only include it when the note is specific enough to follow; "less salt" is a finding without a change, "half the salt" can have one. If a reader added a food without saying how much, the change can add it with the note "amount not given". A straight swap, "used X in place of Y", keeps Y's amount, unless the same amount cannot be meant, such as dried herbs for fresh.

## Foods

`config/foods.json` says what each food is, apart from how a recipe words it. Every entry is one thing you could put in a basket.

- **`kind`** is for varieties that could often stand in for each other: kosher salt is a kind of salt, basmati a kind of rice.
- **`of`** is for the same food in another state, with **`form`** ("dried", "canned", "frozen", "ground") or **`part`** ("zest", "juice", "yolk"): dried thyme is `of` thyme, `form` dried. These cannot stand in for each other, and weigh and cost differently.
- **`choose`** lists what a plain name could mean, whenever a food comes in several forms: thyme is fresh or dried, chickpeas are dried or canned, coriander is a leaf or a seed. There are no defaults, however common one form is. Searching finds the plain name, but a recipe has to use one of the choices.
- **`aka`** holds other names, never one that means two things. **`aisle`**, **`contains`** (allergens) and **`staple`** serve shopping.

In a recipe, work out which form the source means from that recipe: its words (sprigs, leaves, ground), the amount, when it goes in, and what it is listed with. "4 thyme sprigs" are fresh; "1/2 teaspoon thyme" among the ground spices is dried. "Coriander, leaves picked" is cilantro; "1 tablespoon coriander" among the spices is ground. If nothing settles it, keep the plain name with `"unclear": true`, and the page will say that the recipe does not specify. Never pick one quietly.

Two reference tables in the same file turn amounts into weights:

- **`density`** is grams per milliliter, by form when that matters: `{ "chopped": 0.68, "sliced": 0.49 }`.
- **`weights`** is grams for one, by size, by the unit recipes count in, or both: `{ "medium": 110, "large": 150 }`, `{ "clove": 3, "large bunch": 90 }`. Put the usual one first.
- **`weighed`** says where they come from, such as `"USDA 170000"`, the food's number in USDA FoodData Central. A US cup is 236.588 ml.

A weight the recipe itself gives always wins over the tables. Every food needs its own numbers. They are not taken from its `kind`, because lemon juice does not weigh like a lemon.

## What `check` can and cannot see

It makes sure every source sentence belongs to a step, ties each source ingredient to its own food and amount, and compares every measured amount, temperature and time in both directions, so it catches most things lost, changed or made up. It lists foods the catalog lacks without failing the file. It cannot see an ingredient in the wrong step, a wrong heat level, a "do not" that became a "do", a sentence that is listed but whose warning did not make it into our words, a dropped option, a missing `fixed`, a wrong `minutes`, or a step that is hard to follow. When given ids it also prints questions for whoever rereads the file, such as a count that may need to scale. If it is wrong about a file, leave the file true to its source and report it. Never bend a recipe to pass.

## Writing many

To catch up on new links, follow the [write-recipes skill](../.claude/skills/write-recipes/SKILL.md), which gives the order of work.

**While the format is still changing,** each round is a small sample chosen to differ: dish type, source site, length, number of steps and ingredients, one recipe or several on a page, US or metric, with and without reader notes, and pages with no recipe data. After each round, read the results and `recipes misfits`, change the format or the rules, and revise what was already written.

**Once a round brings nothing new,** work in batches of about 10 from one source site, since those share the same quirks.

Either way:

1. **Write.** One agent takes a batch, reads this file, STYLE.md and two finished examples, and writes each recipe from `recipes source`. It lists foods the catalog lacks instead of adding them.
2. **Reread.** A different agent reads each finished page beside its source, looking for what `check` cannot see. It fixes the file and adds any misfit the writer did not record.
3. **Look.** A person reads two or three pages from each batch. If the same thing is wrong in more than one, fix the rule here and redo the batch.

If a source cannot be read, or the page holds no recipe, list the link in `recipes/held.json` with the reason. Never fill gaps from memory. `recipes progress` accounts for every link, and [PLAN.md](PLAN.md) records the rounds, audits and decisions.

## Planned

- **Fahrenheit and Celsius:** a switch, reading temperatures from the instructions.
