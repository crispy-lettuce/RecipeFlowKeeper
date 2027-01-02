# Plan: one ingredient into two or more flows (#261)

Agreed with the household on 1 Jan 2027: single ingredients (separated eggs, an orange's zest and juice) **and** mixtures (a dressing, half used
now and half later). Delete this page when the last step below is done, with `docs/SPEC.md` saying what the app does.

## The line

```
STAGE:
SPLIT eggs -> yolks, whites: separate the eggs [instant]
```

One thing in, two or more parts out. Each part is then a handle like any other, used once by a later stage. The ingredient is written once, so
the shopping list and scaling count it once. `docs/ARCHITECTURE.md` §2 has the format.

## What was decided

- **Rows move only in a recipe with a SPLIT**, and only if the order as written does not work.
- **Dividing is one step.** Ticking either part ticks the division and the ingredient, and nothing on the other part's side.
- **Part names show on the diagram**, underscores as spaces.
- **A combination that cannot be drawn says so in the preview**, in one message, and the recipe keeps separate ingredient lines for one of the
  things divided. It happens when two things are each divided between the same two bowls: rows run in one line, so only one of them can lie between
  the bowls. Several things that divide the same way (leaves and stalks of three herbs) go in one GROUP, split once.
- **A part no step uses is advice**, and never stops a save.
- **Left as separate lines:** an amount used in two goes (100 g of sugar, then 50 g), since each has its own weight; oil, salt and the like; and
  pasta water, which stays in the wording of the step.

## The steps, in order

1. **Reading and layout** (`core.js`): the line, the order of the rows, the timeline, scaling, swaps, `test/validate-recipes.js`. Merged 1 Jan 2027 (#263).
2. **The screen** (`index.html`): the ingredient as one cell across its rows, part names, ticking, cooking mode's START and DONE, the Group Viewer, print and
   PNG, the preview's messages; `help.html`, `docs/SPEC.md`, `changelog.json`. Merged 1 Jan 2027 (#264), app version 2027-01-01.2.
3. **A tablet check in Test Kitchen**: reported done by the household on 1 Jan 2027. Every device reloads first: an older copy of the app does not know the line.
4. **The converter**: instructions, test set and version together. Written, converter version 2027-01-01.1; the household loaded it, and tests 19a to 19e passed on 1 Jan 2027.
5. **Recipes already in the library**, one at a time by `CLAUDE.md`'s procedure for recipe text, the first alone. Each household agrees its own.
   The household's own are done (1 Jan 2027): each recipe's stored text matched its approved md5 afterwards, and the before and after text is in
   `PrivateBackup` (`migrations/2027-01-01-split-261/`). Opening them all in the app is not verified. Other households' are still to agree.
