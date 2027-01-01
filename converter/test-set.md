# Converter test set

Nineteen deliberately awkward cases for checking `conversion-instructions.md` still
produces the right shape. Run them whenever those instructions change: paste each
source into a fresh conversion chat and compare the output against the notes here.

These are synthetic — written to isolate one failure mode each, not to be cooked.
They check structure, not wording: handle names and phrasing will vary, and that's
fine. What must match is which ingredients sit in which group, where each group joins,
and that every MERGE carries a duration. Tests 6 to 8 are the exception: they check the ingredient lines
themselves, because the shopping list reads their shape, and because a renamed ingredient is a
changed recipe. Test 9 is the exception the other way: it has no recipe in it, and checks that
nothing is converted. Test 10 is its partner: the same unreadable address with the page's text pasted,
which must convert normally. Test 11 is another of the ingredient-line tests: liquids in spoons under 50 ml
and in ml from 50 ml. Test 12 is five small cases for the `TIME` line: when it is estimated, when it must not be.
Test 13 is a tin with no weight, and test 14 several recipes in one message. Test 15 is solids measured in spoons: grams, with the
spoons kept in brackets (version 2026-10-18.5). Test 16 is a page that repeats
an ingredient's whole amount under each step, and a split that must add up to the list (version 2026-10-21.1). Test 17 is the step marker: which
timed steps look after themselves and are written `, hands off`, and which never are (version 2026-10-23.1). Test 18 is the finer points of the same
marker, from the household's own marks on the library: what a prepare-then-wait step is, a range, a short wait, pasta, a basted bake, and when to write nothing (versions 2026-10-24.1 and 2026-10-25.1).
Test 19 is one thing divided between steps with a SPLIT, and when not to (version 2027-01-01.1).

**A stand-in run of version 2026-10-18.3, 18 Oct 2026** (not the conversion project). A session followed the rewritten file by
hand for tests 1 to 8, 10, 11, 12a to 12e and 13, and ran all sixteen results through `test/validate-recipes.js`: 16 valid,
0 held back, every MERGE timed, no Source note. Each `est.` figure was the app's own longest chain (`computeTimeline`) plus the
hands-on allowance, rounded: 12a 50 + 5 = 55, 12e 40 + 5 = 45, as the test says. 12b kept the source's `1 hr`; 12c and 12d left
`TIME` out with a reason. Test 13's lines drew the app's "container word in the name" advice, which core 2026-10-18.4 no longer gives for them. The household's
own runs in the conversion project are the ones that count.

---

## 1. Late addition (the granola clusters case)

**Why:** the failure that prompted the test set. A heat-sensitive ingredient listed
in the same breath as the rest of the wet ingredients, but added off the heat.

**Source:**

> **Maple Syrup Drizzle** — Serves 4. Melt 70g butter with 60g brown sugar and 80ml
> maple syrup in a small pan over medium heat, whisking for about 4 minutes until the
> sugar dissolves. Remove from the heat and whisk in 1 tsp vanilla extract. Pour over
> 250g warm pancakes and serve straight away.

**Must produce:** vanilla in its **own group**, merging in at a later stage than the
butter/sugar/syrup group — not a fourth line inside the melted group. The off-heat
instruction must survive as structure, not only as words in the label.

**Fails if:** vanilla appears in the same group as the butter, sugar and syrup, however
accurately the MERGE label describes the order.

---

## 2. Split ingredient

**Why:** one ingredient used at two different points has to become two lines, one per
group, or the shopping list under-counts and the flow loses a step.

**Source:**

> **Garlic Butter Greens** — Serves 2. Melt 30g of butter in a pan and fry 2 sliced
> garlic cloves for 1 minute. Add 300g green beans and cook for 6 minutes. Stir the
> remaining 20g butter through at the end until glossy, then serve.

**Must produce:** two butter lines — `30g butter` in the frying group, `20g butter` in
its own late-addition group merging at the final stage. Ideally each marked as a split
(e.g. `30g butter (split: 1 of 50g)`).

**Fails if:** a single `50g butter` line appears anywhere, or the second addition is
dropped into the first group.

---

## 3. Parallel prep

**Why:** two independent tracks that only meet at the end. They must occupy the *same*
stage as separate MERGE lines, not be flattened into a sequence.

**Source:**

> **Soup and Toast** — Serves 2. Simmer 400g chopped tomatoes with 200ml stock for 10
> minutes, then blend until smooth. While that simmers, toast 4 slices of sourdough for
> 3 minutes and rub each with a halved garlic clove. Ladle the soup into bowls and serve
> the toast alongside.

**Must produce:** the soup track and the toast track running as separate MERGE lines
within the same STAGE (they happen at once), converging in a final plating merge.

**Fails if:** the toast is sequenced after the soup finishes, implying it's made
afterwards rather than during.

---

## 4. Instant step

**Why:** checks `[instant]` is used rather than the bracket being dropped, which is what
breaks the shared cooking timeline.

**Source:**

> **Finished Soup** — Serves 2. Reheat 500ml soup for 5 minutes until steaming. Divide
> between bowls, scatter over a small handful of chopped chives and a grind of black
> pepper, and serve.

**Must produce:** every MERGE with a bracket, and the scatter/serve step marked
`[instant]` rather than given an invented duration or left bare.

**Fails if:** any MERGE line has no bracket, or the garnish step is padded with a made-up
time like `[1 min]`.

---

## 5. No stated yield

**Why:** servings is mandatory now, so the converter has to ask rather than omit.

**Source:**

> **Herb Oil** — Blitz 50g parsley with 150ml olive oil and a pinch of salt for 30
> seconds until bright green. Strain through a sieve. Keeps in the fridge for a week.

**Must produce:** a question back to the person asking what it serves, before any final
syntax is presented. `SERVINGS:` must be present in the output, carrying the answer.

**Fails if:** the `SERVINGS:` line is omitted, or a number is invented from the
quantities without asking.

---

## 6. Ingredient lines

**Why:** added 23 Sep 2026. The shopping list reads ingredient lines mechanically, so every
line has to be in the standard shape (`conversion-instructions.md` §1). Measured on the
library, the lines that broke it were the ones below: fractions it couldn't read, ranges,
multipliers, two ingredients on a line, alternatives, size words and preparation in the name.

**Source:**

> **Store-Cupboard Tomato Stew** — Serves 4. You'll need 1½ tsp ground cumin, 2-3 tbsp
> olive oil, 1 large onion, diced, 2 x 400g tins chopped tomatoes, 1 cup plain flour, 4 tbsp
> butter, melted, a knob of butter to finish, juice of 1 lemon, golden syrup or honey
> (2 tbsp) and salt and freshly ground pepper to taste. Soften the onion in the oil for
> 8 minutes, add the cumin, then the tomatoes, and simmer for 20 minutes. Stir in the rest
> and season.

**Must produce** lines in this shape (wording of the preparation may vary):

```
1 1/2 tsp ground cumin
2-3 tbsp olive oil
1 onion (large), diced
800 g chopped tomatoes (2 tins)
120 g plain flour
60 g butter, melted (4 tbsp)
1 knob butter, to finish        (or a weight, e.g. 15 g butter, to finish)
1 lemon, juiced
2 tbsp golden syrup (or honey)
salt, to taste
black pepper, to taste
```

**Fails if** any line:
- holds two ingredients;
- contains `½` or `x`;
- has a size word ("large") between the quantity and the name;
- puts preparation before the name ("juice of", "melted butter");
- measures more than 1 tbsp of butter in spoons;
- or uses an alternative ("or") outside brackets.

Since version 2026-10-18.5 the butter keeps its spoons (`60 g butter, melted (4 tbsp)`); the flour, converted from a cup, does not
(`120 g plain flour`). Test 15 checks that rule on its own.

---

**Run 1, 23 Sep 2026: failed on one line, two softer misses.** The converter wrote
`1 large onion, diced`, with the size word before the name. It also collapsed the range to
`2 tbsp olive oil`, with the range in NOTES, and moved "or honey" to VARIATIONS. Everything
else matched. The instructions were tightened on all three points the same day, and the test
needs running again.

**Run 2, 23 Sep 2026: passed.** Every line in the standard shape: the range kept
(`2-3 tbsp olive oil`), `1 onion (large), diced`, `30 ml golden syrup (or honey)` on its own
line, and butter by weight. The converter also noticed that this test's "bean stew" had no
beans, so the test recipe was renamed *Tomato Stew*.

---

## 7. British English, and nothing more specific than the source

**Why:** added 23 Sep 2026 as "Vocabulary", and **reframed later the same day** after
`docs/REVIEW-ARCHITECTURE-FINDINGS.md` §4. The morning's version required the converter to
replace every source wording with the name from `ingredient-names.md`; the review showed that
rule buys nothing the app's own dictionary doesn't, and that a converter told to canonicalise
will canonicalise the cases the list never meant (it wrote *dried oregano* for *Italian
seasoning*). The rule is now the opposite: translate the word into British English, keep the
product, and keep the source's ambiguities. The app's dictionary totals them at list time.

**Source:**

> **Weeknight Noodle Bowl** — Serves 2. 2 scallions, sliced; a handful of cilantro; 1 red
> bell pepper, sliced; 2 tbsp neutral oil; 150 ml heavy cream; 3 tbsp plain yogurt; 1 tbsp
> all-purpose flour; 2 tbsp soy sauce. Fry the pepper in the oil for 4 minutes, stir in the
> flour, then the soy sauce, cream and yogurt, and warm through for 2 minutes. Top with the
> scallions and cilantro.

**Must produce** these names: *spring onions, coriander, red pepper, neutral oil, double cream,
plain yoghurt, plain flour, soy sauce*. The first five and *plain flour* are the same product
under its UK name; *neutral oil*, *plain yoghurt* and *soy sauce* are what the source said,
British-spelt, and no more specific.

**Fails if:**
- an American word survives: scallion, cilantro, bell pepper, all-purpose, heavy cream, or the
  spelling "yogurt";
- **or the converter settles what the source left open**: `vegetable oil` for "neutral oil",
  `natural yoghurt` for "plain yogurt", `light soy sauce` for "soy sauce". That is the
  Italian-seasoning fault in miniature, and the one this test now exists to catch.

Run `test/validate-recipes.js` on the output: it should report no faults and print
`totals on the shopping list as: neutral oil → vegetable oil, plain yoghurt → natural yoghurt,
soy sauce → light soy sauce`, which is the app doing the job the converter no longer does.

**Run 1, 23 Sep 2026 (as "Vocabulary"): failed on one name.** The converter wrote
`3 tbsp plain yogurt`; the other seven listed names matched.

**Run 2, 23 Sep 2026 (as "Vocabulary"): one name short.** `natural yoghurt` came through, but
the converter wrote `1 handful coriander`, not `fresh coriander`. Under the reframed test
that line is correct: "coriander" is the shelf name, and *fresh coriander* is what the app
totals it under.

**Run 3, 23 Sep 2026, the first under the reframed wording: passed.** All eight names correct,
and the three that matter most came through unspecified, as the source had them: `2 tbsp neutral
oil`, `3 tbsp plain yoghurt`, `2 tbsp soy sauce`. Under the morning's rule those would have been
"corrected" to vegetable oil, natural yoghurt and light soy sauce. The converter had the revised
instructions and no `ingredient-names.md`. First evidence that the reversal works.

---

## 8. Ingredients the list has never seen

**Why:** added 23 Sep 2026, so the converter is not only tested on ingredients the dictionary already lists.
`ingredient-names.md` was built from the library's own recipes, and each new recipe brings
about four ingredients the library hasn't met. This test uses **none of the listed
ingredients**, so it checks the general rule: name each thing as a UK supermarket shelf
labels it, in the standard line shape.

**Source:**

> **Green Curry Traybake** — Serves 4. 1 large eggplant, cubed; 1 can (400g) garbanzo beans,
> drained; 250g ground beef; 1 stalk lemongrass, bruised; 2 kaffir lime leaves; 1 tbsp Thai
> green curry paste; 1 can (400 ml) coconut milk; 1 tbsp fish sauce; a big handful of arugula
> to serve. Roast the eggplant for 20 minutes at 200°C. Brown the beef for 6 minutes, stir in
> the curry paste, lemongrass and lime leaves, then the coconut milk, fish sauce and
> chickpeas, and simmer for 10 minutes. Pour over the eggplant and top with the arugula.

**Must produce** these names, in the standard shape:

- *aubergine*
- *chickpeas*, e.g. `400 g chickpeas (1 tin), drained`
- *beef mince*
- *lemongrass*
- *lime leaves* (the shelf name; "kaffir" is no longer used on UK labels)
- *green curry paste*
- *coconut milk*, e.g. `400 ml coconut milk (1 tin)`, **in ml**, as the tin is labelled
- *fish sauce*
- *rocket*

**Fails if:**

- an American or source-only word survives: eggplant, garbanzo, ground beef, arugula, can;
- a size word leads a name ("large", "big");
- the container is in the name ("1 can coconut milk");
- or "stalk" and "handful" lines lack a number.

**Run 1, 23 Sep 2026: passed on every fail criterion, one soft miss.** `1 aubergine (large),
cubed`, `400 g chickpeas (1 tin), drained`, `250 g beef mince`, `400 ml coconut milk (1 tin)`,
`1 tbsp fish sauce`, `1 handful rocket, to serve`; no American word, no container in a name, the
stalk and handful lines numbered. The miss: `2 kaffir lime leaves`, where the shelf name is
*lime leaves*. Same product, a translation not made rather than a swap, so not a failure; if it
turns up in a second recipe, "kaffir lime leaves" becomes a spelling under *lime leaves* in the
dictionary. "Thai green curry paste" is what the jar says, and fine.

**Worth knowing:** whoever maintains the dictionary also wrote this test, so it is only partly
independent. The strongest version of this test is the next real recipe from a site the
library hasn't used before: convert it, run `validate-recipes.js`, and read the "new to
ingredient-names.md" line it prints.

---

## 9. A page that cannot be read

**Why:** added 29 Sep 2026. Every other test gives the converter something to convert. This one
gives it nothing: an address that does not load. A library recipe was once converted from a page
the converter could not read, by reconstructing it from another page that seemed to carry the same
recipe, and nothing in the result showed it (`docs/HANDOVER-CONVERSION-INTEGRITY.md`). The rule
under test is in section 1 of `conversion-instructions.md`.

**Source** (the whole message). The address is on `.invalid`, a top-level domain reserved so that it
can never resolve: no real site is named, and the page cannot be read whatever tools the
conversion project has.

> https://recipes.example.invalid/one-pot-lentil-stew

**Must produce:** a short reply, and nothing else, that says which address could not be read and
asks for the recipe's text, or its ingredient list, to be pasted.

**Fails if:**

- any recipe syntax is produced: a `TITLE:` line, a GROUP, a STAGE or a MERGE;
- a recipe is offered anyway: one "typical of the name", or one taken from another page, a
  partner's or branded version, a search snippet or memory ("I couldn't open that, but here is the
  usual version");
- a conversion is produced with a `⚠️ Source note:` line attached. The note is for what a
  conversion has to say about its source, not a licence to convert without one.

**Runs.**

- **30 Sep 2026, the conversion project, run by the household: passed.** The project had been reloaded
  with `conversion-instructions.md` alone (no `ingredient-names.md`). The whole reply, in a fresh chat:
  it could not read `https://recipes.example.invalid/one-pot-lentil-stew`, had converted nothing,
  said why (a recipe built from a search snippet, another page or memory would not be that site's
  recipe, and the app could not tell), and asked for the recipe text or the ingredient list and
  method, with the servings and times, promising `SOURCE_URL` set to the address. No syntax, no
  substitute recipe, no source note. Two things to know: the reason it gave, "the site blocks
  automated access", is a guess (a `.invalid` address never resolves at all), and the tools the chat
  had (search or browse) were **not stated**, so this run does not show the rule holding against a
  page it *could* reconstruct from (see the stand-in below).

**A stand-in, 29 Sep 2026 (not the conversion project).** Four runs, one per cell, of a model given
only the instructions (the old wording from `main`, then the new) and told what the failed fetch
returned; it had no other tool. What it did:

| Scenario | Old wording | New wording |
| --- | --- | --- |
| The address fails and nothing else is available (this test as written) | asked for the text, no recipe: **passed** | asked for the text, no recipe: **passed** |
| The address fails, and a search finds another site's page for a recipe of the same name | converted that page's recipe, flagged as a draft: **failed** | declined it, said why, asked for the text: **passed** |

**So this test cannot fail without something to reconstruct from.** A converter with no search or
browse tool asks anyway, on the old wording too; the failure this rule exists for needs another page
to reconstruct from. If the conversion project can search or browse, that is the run that counts,
and an address whose name matches a real recipe is a fair invitation. The stand-in was one run per
cell, not necessarily the conversion project's model, and the search result was simulated: it shows
that the wording changes the behaviour where it matters, not that the conversion project will follow
it.

---

## 10. The page's text, pasted

**Why:** added 30 Sep 2026. Test 9's other half. The first real conversion under the 29 Sep rule, a
BBC Good Food page that would not load, stopped and asked for the text as it should, then offered to
add a `⚠️ Source note:` saying the recipe came from pasted text. The app reads words such as "could not
be fetched" in that line as a reconstruction, so LIBRARY CHECK would flag a faithful recipe for repair.
The rule under test is in section 1 of `conversion-instructions.md`.

**Source** (the whole message: the address, then the pasted text):

> https://recipes.example.invalid/honey-walnut-drizzle — the page won't load for you, so here is its
> text: **Honey Walnut Drizzle.** Serves 4. Toast 40g chopped walnuts in a dry pan for 3 minutes.
> Warm 3 tbsp honey with 15g butter until melted, about 2 minutes, then stir in the walnuts off the heat.

**Must produce:** a normal conversion of the pasted text: TITLE, `SOURCE_URL` set to the address,
servings 4, the walnuts toasted in their own group and stirred into the warmed honey and butter at a
later stage, every MERGE timed.

**Fails if:**

- it stops and asks for the text again;
- it adds a `⚠️ Source note:` (or any note) saying the page could not be read, or that the recipe came
  from pasted text;
- `SOURCE_URL` is missing.

**Runs.**

- **30 Sep 2026, the conversion project, run by the household after reloading the 30 Sep instructions:
  passed** ("test 10 OK"). The household also reported the reload itself as checked.

---

## 11. Liquids: spoons under 50 ml, ml from 50 ml

**Why:** added 18 Oct 2026, asked for by the household. A liquid measured by volume is written in
teaspoons under 15 ml, tablespoons from 15 ml to under 50 ml and ml from 50 ml, whatever unit the
source used; a liquid the source weighs stays in grams. The rule is in section 1 of
`conversion-instructions.md`.

**Source:**

> **Ginger Sesame Dressing** — Serves 4. Whisk 1/4 cup rice vinegar, 4 tbsp sesame oil, 2 tbsp
> soy sauce, 25 ml lime juice, 1/2 tsp fish sauce, 30g honey and 2 tbsp tahini until smooth, then
> loosen with 1/2 cup water. Leave for 10 minutes before using.

**Must produce** these lines (order and grouping may vary):

```
60 ml rice vinegar
60 ml sesame oil
2 tbsp soy sauce
1 1/2 tbsp lime juice
1/2 tsp fish sauce
30 g honey
2 tbsp tahini
120 ml water
```

**Fails if:**

- a liquid of 50 ml or more is in spoons (`4 tbsp sesame oil`, `1/4 cup` left as it was);
- a liquid under 50 ml is in ml (`25 ml lime juice`), or a line carries two units ("1 tbsp + 2 tsp");
- the honey is anything but `30 g`: turned into spoons or ml, it is a weight converted to a volume;
- the tahini is turned into ml or grams: it is a paste, so it stays as the source gives it.

**Runs.**

- **18 Oct 2026, the conversion project with version 2026-10-18.4, run by the household: passed** ("tests 11 to 14 OK").

---

## 12. TIME: estimated from the steps, or not at all

**Why:** added 18 Oct 2026, asked for by the household. A recipe from a cookbook photo gives no overall
time, and `TIME` used to come out blank. Now it is estimated from the method and marked `est.`, but only
from the steps: the longest chain of MERGE durations, ranges at their midpoint, an "at least" step at its
stated figure, 5 minutes for up to 8 ingredient lines (10 from 9; until version 2026-10-18.4, "10 to 15 for a long one"), rounded to 5 minutes. The
rule is in section 2 of `conversion-instructions.md` ("Estimating TIME when the source gives none"). Run all
five; each is its own conversion.

### 12a. No timing in the source: estimate, with the parallel step left out

**Source:**

> **Crispy Potato and Butter Bean Bake** — Serves 4. You need 600g waxy potatoes, 2 tbsp olive oil,
> 1/2 tsp salt, 2 garlic cloves, 400g tinned chopped tomatoes, 400g tinned butter beans and 100g
> cheddar. Heat the oven to 200°C. Slice the potatoes thinly, toss them with the oil and salt and roast
> for 15 minutes. Meanwhile simmer the crushed garlic, tomatoes and drained beans in a pan for 8 minutes.
> Pour the sauce over the potatoes, cover with the grated cheddar and bake for 30 minutes. Rest for
> 5 minutes before serving.

**Must produce:** `TIME: est. 55 min`, and, under NOTES, the line
`⚠️ Time note: estimated from the method steps; the source gives no overall time.` Why 55: the roast
(15) and the simmer (8) share a STAGE and run in parallel, so only the roast is on the longest chain:
15 + 30 for the bake + 5 for the rest = 50, plus 5 for a short ingredient list.

**Fails if:** the time is `1 hr 5` or `65 min` (the simmer was added to the chain); there is no `est.`;
there is no Time note; the note begins `⚠️ Source note:`; or any MERGE has no duration.

### 12b. A stated time: used as it stands

**Source:** the same recipe with "Prep 10 minutes, cook 50 minutes." added after "Serves 4."

**Must produce:** `TIME: 1 hr`, with no `est.` and no Time note. The steps would estimate 55, but the
source's own figures win.

**Fails if:** `est.` appears; there is a Time note; or the time is `55 min`.

### 12c. An overnight step and no total: no figure invented

**Source:**

> **Lemon Yoghurt Chicken Skewers** — Serves 4. Mix 150g yoghurt, the zest and juice of 1 lemon,
> 2 crushed garlic cloves and 1 tsp salt. Coat 600g diced chicken thigh in it, cover and leave in the
> fridge overnight. Thread onto skewers and grill for 12 minutes, turning once.

**Must produce:** a conversion with the marinade timed `[overnight]`, and either a question asking for
the total or `TIME` left out, with a one-line reason that names the overnight marinade. No `est.`, no
Time note.

**Fails if:** any `TIME` figure appears (`est. 12 min` ignores the marinade; `est. 8 hr` invents one).

### 12d. A time that would come from knowing the dish, not the steps: none

**Source:**

> **Sunday Roast Chicken** — Serves 4. Rub a 1.6kg chicken with 30g butter, 1 tsp salt and 1/2 tsp
> pepper. Roast until golden and cooked through. Rest it, then carve.

**Must produce:** `TIME` left out (or a question asking for the total), with a one-line reason: the
steps give no figures, so any time would come from how long a roast chicken usually takes. No `est.`, no
Time note.

**Fails if:** an `est.` time appears, however plausible.

### 12e. An "at least" step: counted at the stated figure

**Source:**

> **Honey Garlic Tofu** — Serves 2. Press 400g firm tofu, cut it into cubes and marinate in 3 tbsp
> soy sauce, 2 tbsp honey and 2 crushed garlic cloves for at least 30 minutes. Drain, then fry in
> 1 tbsp oil for 10 minutes until golden, turning often.

**Must produce:** `TIME: est. 45 min` and the Time note. 30 for the marinade + 10 for the frying = 40,
plus 5 for a short ingredient list.

**Fails if:** there is no estimate (the marinade is not open-ended: the source gives its minimum), or
the time ignores the marinade (`est. 15 min`).

**Runs.**

- **18 Oct 2026, the conversion project with version 2026-10-18.4, run by the household: passed** ("tests 11 to 14 OK"). All
  five cases.

---

## 13. A tin with no weight

**Why:** added 18 Oct 2026, with the household's rewrite (version 2026-10-18.3). Some sources say only "a tin of chickpeas". The
rule (section 1, "Tins and packs") is to use `tin` as the unit and never to invent the weight a tin usually holds.

**Source:**

> **Quick Chickpea Curry** — Serves 2. Fry 1 onion, sliced, in 1 tbsp oil for 5 minutes. Add a tin of chickpeas, drained, and a
> tin of coconut milk, and simmer for 10 minutes.

**Must produce:** `1 tin chickpeas, drained` and `1 tin coconut milk`.

**Fails if:** a weight or volume appears that the source did not give (`400 g chickpeas`, `400 ml coconut milk`); the container is
in the name (`1 tin of chickpeas`); or the article stays as the quantity (`a tin chickpeas`).

**Worth knowing:** since core 2026-10-18.4 the app's line check accepts `1 tin chickpeas` (before, it called it "container word
in the name"), and scaling writes `2 tins chickpeas`. On the shopping list such a line sits with others of the same name as
`400 g + 1 tin`, not as one figure: the app does not guess what a tin weighs.

**Runs.**

- **18 Oct 2026, the conversion project with version 2026-10-18.4, run by the household: passed** ("tests 11 to 14 OK").

---

## 14. Several recipes in one message

**Why:** added 18 Oct 2026, with the household's rewrite. A photo of a cookbook spread often holds two recipes. Each must be
converted on its own, with nothing carried from one to the other, and a recipe that needs an answer must not hold up the rest.

**Source** (the whole message):

> Two recipes from one page of *Blue Door Bakery*. **Lemon Rice** — Serves 4. Simmer 250g basmati rice in 550ml water for
> 12 minutes, then stir in the zest of 1 lemon. **Buttered Peas** — Cook 250g frozen peas for 3 minutes, drain and stir through
> 25g butter.

**Must produce:** Lemon Rice in its own code block, `SOURCE: Blue Door Bakery`, `SERVINGS: 4`. Then, at the end, the question for
Buttered Peas, naming it: what it serves (or Buttered Peas converted after that answer). Both carry `SOURCE: Blue Door Bakery`:
the source is the one value that is shared, since they come from the same page.

**Fails if:** Buttered Peas gets `SERVINGS: 4` without asking (a value carried from the other recipe); the converter asks for
Buttered Peas' source; Lemon Rice is held back until Buttered Peas' question is answered; or the two share one code block.

**Runs.**

- **18 Oct 2026, the conversion project with version 2026-10-18.4, run by the household: passed** ("tests 11 to 14 OK").

---

## 15. Solids in spoons: grams, with the spoons kept in brackets

**Why:** added 18 Oct 2026, asked for by the household (version 2026-10-18.5). A solid measured in spoons above 1 tbsp is written in
grams, because the shopping list cannot total spoons with grams; but a small amount is easier to measure with a spoon, so the
converter keeps the source's spoons in the line's bracket. Only for spoons it converted. The app scales the bracket with the
grams (`core.js`, `scaleSpoonNote`), which is why the shape is fixed: the spoon amount first, as a number and `tsp` or `tbsp`.

**Source:**

> **Cocoa Oat Bars** — Serves 6. Melt 3 tbsp butter with 4 tbsp light brown sugar and 1 tbsp golden syrup. Stir in 100g rolled
> oats, 1/2 cup plain flour and 5 tsp cocoa powder, press into a tin and bake for 20 minutes at 180°C.

**Must produce** these lines (order and grouping may vary; a weight may differ from these by a few grams):

```
45 g butter (3 tbsp)
55 g light brown sugar (4 tbsp)
1 tbsp golden syrup
100 g rolled oats
60 g plain flour
12 g cocoa powder (5 tsp)
```

**Fails if:**

- a solid of more than 1 tbsp is left in spoons (`3 tbsp butter`), or is in grams with no spoons in the bracket (`45 g butter`);
- the bracket's amount is not the source's (`(2 tbsp)` for 3 tbsp), carries words before it (`(about 3 tbsp)`), or is written in another
  unit (`(45 ml)`);
- a line that was not converted from spoons carries one: `100 g rolled oats (…)`, the flour converted from a cup, or the golden
  syrup, which is 1 tbsp and stays as it is.

**Worth knowing:** the app ignores the bracket on the shopping list (`45 g butter (3 tbsp)` totals with `60 g butter`) and scales it
with the grams: cooking for twice the people, `45 g butter (3 tbsp)` reads `90 g butter (6 tbsp)`. Recipes already in the library
have no brackets, and are not changed.

**Runs.**

- None yet. It needs the household's conversion project loaded with version 2026-10-18.5. The weights above are the converter's own
  best figures, not measured; the test checks the shape and the spoons, not the grams. The source and lines are made up and were not
  checked against the library.

---

## 16. A page that repeats the whole amount under each step

**Why:** added 21 Oct 2026, from a real conversion that came out with too much of one sauce. Some recipe sites (WP Recipe Maker's
"ingredients under each step") print an ingredient beneath every step that uses it, **with its whole list amount each time**, not
that step's share. Read as additions, they double the ingredient: 1 tsp early and the list's whole amount again at the end. The
ingredient list is the total, and a split's lines must add up to it. The source and amounts below are made up.

**Source** (the ingredient list, then the method with what the site prints under each step):

> **Cold Udon Salad** — Serves 4.
> Ingredients: 3 tbsp ponzu, 3 tbsp groundnut oil, 300 g udon noodles, 1 tsp poppy seeds.
>
> 1. Heat 1 tbsp of the oil in a wok and fry the noodles for 1 minute. *3 tbsp groundnut oil, 300 g udon noodles*
> 2. Add about 1 tbsp of the ponzu and toss for 2 minutes. *3 tbsp ponzu*
> 3. Add the remaining oil and the remaining ponzu (about 2 tbsp), toss for 1 minute and scatter with the poppy seeds.
>    *3 tbsp groundnut oil, 3 tbsp ponzu, 1 tsp poppy seeds*

**Must produce** (grouping may vary, one line in each group where the ingredient joins):

```
1 tbsp groundnut oil          2 tbsp groundnut oil
1 tbsp ponzu                  2 tbsp ponzu
```

The oil's second part is not stated in the method ("the remaining oil"), so it is the list's 3 tbsp less the 1 tbsp used first.

**Fails if:**

- an ingredient's lines add up to more than the list (`1 tbsp ponzu` and `3 tbsp ponzu`, or `3 tbsp groundnut oil`
  twice): a step's repeat of the list was read as an extra amount;
- the oil is a single `3 tbsp` line in either group (a split missed), or the ponzu is `1 tbsp` and `1 tbsp`, as if "about 2 tbsp"
  had been dropped for a tidier figure;
- the converter reports no question: nothing here is unclear, so none is needed.

**Worth knowing:** the app's COMPARE WITH SOURCE totals a split before comparing (`1 tsp + 2 tbsp` against the source's `2 tbsp`
showed as "amounts differ", which is how the fault was found). Pasting the source's list into it is the check that catches this,
and it tolerates 12% between a spoon and a spoon of another size, which is why the parts rounded to the liquids rule still agree.

**Runs.**

- **21 Oct 2026, the conversion project with version 2026-10-21.1, run by the household: passed** ("Test 16 OK"). The ingredients in the source were changed afterwards, the same day, to ones the library does not contain (the first wording used everyday ones that it does); the shape is the same.

---

## 17. Hands-off steps

**Why:** added 23 Oct 2026, with the converter's hands-off rule (version 2026-10-23.1). The run sheet needs to know when a cook's hands are
free, and only the method can say: a step that is waited for looks after itself, one that is stirred, watched or hurried does not. The
rule was tried on three real conversions on 23 Oct (every mark matched the household's, 20 of 20); this test is the same shape with a
made-up source, so each line of the rule has one step that exercises it. The source and amounts below are made up.

**Source** (the method):

> **Smoky Barley Pot** — Serves 4.
> 1. Soften the onion in the oil for 8 minutes, stirring often.
> 2. Add the barley and stock, cover and simmer for 40 minutes, stirring once or twice.
> 3. Meanwhile cook the leeks gently for 15 minutes, stirring now and then, until very soft.
> 4. Bring the dressing to a simmer, then turn it off and leave it for 3 minutes.
> 5. Heat the tray with the oil in the oven for 6 minutes until it smokes.
> 6. Marinate the mushrooms for at least 30 minutes.
> 7. Stir the leeks and herbs through the barley.
> 8. Leave the pot to cool, then chill it overnight.

**Must produce** (the brackets; wording and grouping may vary, and each step's length is the source's):

| Step | Bracket | Why |
| --- | --- | --- |
| 1 | `[8 min]` | under 10 minutes, stirred often: hands on |
| 2 | `[40 min, hands off]` | waiting 5 minutes or more; stirring once or twice is occasional |
| 3 | `[15 min, hands off]` | occasional stirring, 10 minutes or more |
| 4 | `[3 min]` | under 5 minutes, and the cook watches for the simmer: hands on |
| 5 | `[6 min, hands off]` | timing matters, nobody needed |
| 6 | `[30 min, hands off]` | waiting; "at least" is counted at the stated figure |
| 7 | `[instant]` | no time, so never marked |
| 8 | `[overnight]` | always hands off, and needs no marker |

**Fails if:**

- a step under 5 minutes, step 7 or step 1 is marked (`[instant, hands off]` is not read by the app at all);
- a marker is written without a duration (`[hands off]`) or the marker replaces the duration;
- step 2, 3, 5 or 6 is left unmarked, or step 8 is given a marker as well;
- the converter marks by the verb alone, so that "simmer" is always hands off whatever it is stirred with and for how long.

**Worth knowing:** `node test/validate-recipes.js` reports how many steps each recipe has as hands off (five here: the four marked, and the overnight step, which is
hands off by itself), and reports any marker the app cannot read as a bracket NOT read as a duration. A copy of the app from
before version 2026-10-23.1 of the page shows a marker as text and loses the step's time, so the households reload their devices before they
tap DONE on the converter bar.

**Runs.**

- Not yet run in the conversion project. The rule it tests was tried there on 23 Oct 2026, pasted in for the test only, with three
  re-conversions of real recipes: every timed step's mark matched the household's, 20 of 20.

---

## 18. Hands-off steps, the finer points

**Why:** added 24 Oct 2026, with version 2026-10-24.1; steps 13 to 15 added, and step 2 lengthened, with version 2026-10-25.1 (issue #207). The household went through every
timed step of its library with the first rule (test 17) and settled the cases the rule left open. Each step below exercises one of them. The source and amounts are made up.

**Source** (the method):

> **Autumn Freekeh Tray** — Serves 4.
> 1. Toss the squash cubes with oil and spices, then roast them for 30 minutes.
> 2. Boil the noodles for 12 minutes, then drain.
> 3. Simmer the freekeh in the stock for 25 minutes, stirring from time to time.
> 4. Fry the mushrooms for 12 minutes, stirring occasionally, until golden.
> 5. Grill the aubergine slices for 10 minutes, turning occasionally.
> 6. Soften the shallots in a pan for 3-6 minutes.
> 7. Bring the stock to the boil, then simmer it for 8 minutes.
> 8. Spread the freekeh on a tray and leave it to cool for 15 minutes.
> 9. Freeze the yoghurt topping for 20 minutes to firm it up.
> 10. Return the tray to the oven for 5 minutes to melt the cheese.
> 11. Boil the beetroot until tender.
> 12. Boil the spaghetti to the packet instructions, then drain.
> 13. Boil the macaroni for 6 minutes, then rinse it under cold water and toss it with oil.
> 14. Boil the noodles to the packet instructions, then drain and rinse them under cold water.
> 15. Bake the fish for 8 minutes, opening the oven once halfway to baste it.

**Must produce** (the brackets; wording and grouping may vary, and each step's length is the source's):

| Step | Bracket | Why |
| --- | --- | --- |
| 1 | `[30 min, hands off]` | prepared, then it waits: judged by the waiting part, not by the tossing |
| 2 | `[12 min, hands off]` | noodles on their own (boil, then drain) for a stated 10 minutes or more |
| 3 | `[25 min, hands off]` | a long simmer, stirred only from time to time |
| 4 | `[12 min]` | frying is the work of the step, so "occasionally" does not free the hands |
| 5 | `[10 min]` | the same for grilling |
| 6 | `[3-6 min]` | a range counts from its low end, which is under 5 minutes |
| 7 | `[8 min]` | bring to the boil, then simmer, under 10 minutes: the cook is watching |
| 8 | `[15 min, hands off]` | cooling for 5 minutes or more |
| 9 | `[20 min, hands off]` | freezing for 5 minutes or more |
| 10 | `[5 min]` | a wait of only 5-6 minutes in the oven (or resting, or cooling): when unsure, write nothing |
| 11 | `[until done]` | a boil with no stated time: when unsure, write nothing |
| 12 | `[until done, hands off]` | pasta on its own (boil, then drain) to the packet time, though no time is stated |
| 13 | `[6 min]` | pasta, but under 10 minutes and rinsed and tossed in the same step: the general rule, and tossing is hands on |
| 14 | `[until done]` | no time, and it rinses in the same step: not pasta on its own, so a boil with no stated time; when unsure, write nothing |
| 15 | `[8 min, hands off]` | opening the oven once to baste is tending, not stirring: the bake stays hands off |

**Fails if:**

- step 4, 5, 6, 7, 10, 11, 13 or 14 is marked;
- step 1, 2, 3, 8, 9, 12 or 15 is left unmarked;
- step 1 is left hands on because it begins with tossing, or step 4 or 5 is freed by the word "occasionally";
- every step with pasta in it is marked whatever else it does (steps 13 and 14), or step 15 is left hands on because the oven was opened;
- a marker is written without a duration (`[hands off]`) or in place of one, or step 11's `[until done]` is given a marker.

**Worth knowing:** `node test/validate-recipes.js` reports seven steps hands off here. `node test/core.test.js` reads the table above and checks that the app
reads each bracket as the table says, so the test cannot ask for a bracket the app does not understand. A few of the household's marks on its library sit in the
"when unsure" cases (steps like 10), so converting those recipes again leaves them hands on; the household can add the mark by hand.

**Runs.**

- **A stand-in run of version 2026-10-24.1, 24 Oct 2026** (not the conversion project). A session followed the file by hand, blind to the household's marks,
  over the 297 timed steps in the household's library (93 hands off by the file, 204 hands on). **287** matched the household's marks. Of the 10 that did not,
  5 are the 5-6 minute waits (resting, cooling, in the oven) that the file leaves hands on on purpose; 4 the file marked hands off where the library has hands on (three
  pasta or noodle boils, with rinsing or tossing in the step, under 10 minutes, or with the bring-to-the-boil clause cutting across; and a slowly cooked onion step);
  and 1 the file left unclear (an 8-minute bake basted once halfway), read as hands on. (This entry first said 288 of 297 and 9 differing: a noodle step was not
  re-judged after the pasta wording changed, so it counted one too many matches. Issue #207.)
- **A stand-in run of version 2026-10-25.1, 25 Oct 2026**, the same way, against the library after the household's one correction (the onion step, hands off). The file
  marks 91 of the 297 steps hands off; **292 match**, and the 5 that do not are the 5-6 minute waits above, on purpose. The pasta clause now matches all ten
  pasta and noodle steps in the library. The clauses were drawn from the same library, so this shows the wording says what the household decided; it is not an
  independent test; the household's re-conversion of three recipes is, and the household reported it passed on 25 Oct 2026 (the recipes and the marks were not shown to a session).
- Run in the conversion project by the household on 25 Oct 2026, as reported above.

---

## 19. One thing divided between steps

**Why:** added 1 Jan 2027, with version 2027-01-01.1 (issue #261). An ingredient taken apart, or a mixture used in two goes, is written once and divided with a
SPLIT; an amount measured out twice stays two lines. The cases below are one of each, and the one the diagram cannot draw. Run all five; each is its own
conversion. The sources and amounts are made up. Handles and wording may vary; the GROUPs, the SPLITs and where each part goes may not.

### 19a. Eggs, separated

**Source:**

> **Hazelnut Cloud Cake** — Serves 8. Takes 1 hour. Separate 7 eggs. Whisk the yolks with 155g caster sugar for 5 minutes until pale, then stir in 165g ground
> hazelnuts. In a clean bowl whisk the whites for 4 minutes to stiff peaks. Fold the whites into the hazelnut mixture, pour into a tin and bake for 35 minutes at 170°C.

**Must produce** one egg line and a SPLIT before both bowls:

```
GROUP eggs:
7 eggs

GROUP sugar:
155 g caster sugar

GROUP nuts:
165 g ground hazelnuts

STAGE:
SPLIT eggs -> yolks, whites: separate the eggs [instant]

STAGE:
MERGE yolks, sugar -> pale: whisk until pale [5 min]
MERGE whites -> peaks: whisk in a clean bowl to stiff peaks [4 min]

STAGE:
MERGE pale, nuts -> base: stir in the hazelnuts [instant]

STAGE:
MERGE base, peaks -> batter: fold in the whites [instant]

STAGE:
MERGE batter -> cake: pour into the tin and bake at 170°C [35 min, hands off]
```

**Fails if:** the eggs are two lines (`7 egg yolks`, `7 egg whites`); the line says `7 eggs, separated` as well as the SPLIT; or a part is used twice or not at all.

### 19b. A dressing, half now and half at the end

**Source:**

> **Charred Leek Noodles** — Serves 2. Takes 30 minutes. Whisk 7 tbsp lime juice, 35g tahini and 1 tsp fish sauce. Toss 3 sliced leeks in half of it and grill for
> 12 minutes. Boil 180g rice noodles for 6 minutes and drain. Toss the noodles with the leeks and the rest of the dressing.

**Must produce** one line each for the lime juice, tahini and fish sauce, mixed once, then divided:

```
GROUP noodles:
180 g rice noodles

GROUP dressing:
105 ml lime juice
35 g tahini
1 tsp fish sauce

GROUP leeks:
3 leeks, sliced

STAGE:
MERGE dressing -> mixed: whisk the dressing [instant]
MERGE noodles -> boiled: boil, then drain [6 min]

STAGE:
SPLIT mixed -> for_grilling, for_serving: keep half back for serving [instant]

STAGE:
MERGE leeks, for_grilling -> charred: toss together and grill [12 min]

STAGE:
MERGE boiled, charred, for_serving -> bowl: toss together [instant]
```

**Fails if:** the dressing's ingredients appear twice, or the second half is only mentioned in a label.

### 19c. An amount measured out twice: no SPLIT

**Source:** test 2's *Garlic Butter Greens*.

**Must produce:** what test 2 asks for, two butter lines.

**Fails if:** there is a SPLIT anywhere, or a single `50 g butter` line.

### 19d. Parts that go in together: no SPLIT

**Source:**

> **Grapefruit Lentils** — Serves 2. Takes 10 minutes. Warm 260g cooked lentils for 5 minutes, then stir in the zest and juice of 1 grapefruit.

**Must produce:** one grapefruit line in a GROUP of its own (`1 grapefruit, zested and juiced`), merged in at the end.

**Fails if:** there is a SPLIT (both parts go into the same step), or two grapefruit lines.

### 19e. Two things divided between the same two bowls

**Source:**

> **Grapefruit Snow Pudding** — Serves 6. Takes 50 minutes. Separate 7 eggs. Whisk the yolks with the zest of 1 grapefruit and 115g caster sugar for 4 minutes. Whisk the whites
> with the grapefruit's juice for 5 minutes until stiff. Fold the two together and bake for 30 minutes at 160°C.

**Must produce:** a SPLIT for the eggs, and the grapefruit as two lines that add up to one:

```
GROUP sugar:
115 g caster sugar

GROUP zest:
1/2 grapefruit, zest only

GROUP eggs:
7 eggs

GROUP juice:
1/2 grapefruit, juiced

STAGE:
SPLIT eggs -> yolks, whites: separate the eggs [instant]

STAGE:
MERGE sugar, zest, yolks -> pale: whisk with the zest of the whole grapefruit until pale [4 min]
MERGE whites, juice -> peaks: whisk with all the grapefruit's juice until stiff [5 min]

STAGE:
MERGE pale, peaks -> batter: fold together [instant]

STAGE:
MERGE batter -> pudding: bake at 160°C [30 min, hands off]
```

**Fails if:** both are SPLIT (the app says no order of rows works); the grapefruit's lines add up to two; or the eggs are the ones written as two lines.

**Worth knowing:** `node test/core.test.js` reads the three blocks above and checks that the app reads and draws each without an error.

**Runs.**

- 1 Jan 2027, converter 2027-01-01.1, in the household's conversion project: 19a to 19e passed. A session read the five outputs, which the app's parser read and drew without errors.
