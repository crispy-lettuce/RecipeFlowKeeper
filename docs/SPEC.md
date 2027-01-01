# Recipe Wrangler: what the app is and does

A reference for anyone picking the project up: what the app is for, what each screen does, what it is built on, and the
rules it keeps. It is a specification of the app **as it stands**, not a history and not exhaustive. For how the code is
built read `docs/ARCHITECTURE.md`; for the household's own how-to read `help.html`; for what changed and when, `changelog.json`.

**Written 22 Oct 2026** from the app at version `2026-10-22.1` (core `2026-10-21.5`), by reading `help.html`, `changelog.json`,
`docs/ARCHITECTURE.md`, `docs/BUILD-BRIEF.md`, `index.html` (the sidebar and its views) and `core.js`. Not checked against the
live database today. Table and function counts are as `docs/INFRASTRUCTURE.md` last recorded them (12 Oct).

---

## 1. Purpose and users

A private recipe app for a few households of one family. It is used mainly from a **tablet propped up in the kitchen**, and from
phones and a laptop. It does five things:

1. Keeps a **library of recipes**, each stored as a *flow* (§3), so a recipe is read as a diagram of what happens when.
2. **Plans** the next fortnight, day by day, and can put the plan in Google Calendar.
3. Builds a **shopping list** from the plan, adding amounts across recipes.
4. Helps you **cook**: scaling, ticking through the diagram, cooking several dishes at once.
5. Keeps a **food diary** of what was eaten, including meals with no recipe.

It is not a public product: there is no sign-up, no ads, no analytics, and the terms say so (`terms.html`, `privacy.html`).

**Household.** Everything a person sees belongs to their household (their recipes, plan, diary, settings). Accounts are made
by hand and linked to a household (`docs/ONBOARDING.md`); one account belongs to one household. Three households exist: the
family's, a second family household, and **Test Kitchen**, used for testing. Households can let each other browse recipes (§6.8).
Nothing else is shared.

---

## 2. The system

| Part | What it is |
| --- | --- |
| **The app** | Two files: `index.html` (page, styles, data layer, every screen) and `core.js` (pure functions and the ingredient dictionary), plus `styles/modernist.css`. No build step, no framework. Served by **GitHub Pages from `main`**, so every merge goes live. Also `help.html`, `privacy.html`, `terms.html`, `changelog.json` |
| **Backend** | **Supabase** (project RecipeWrangler, EU): Postgres with row-level security on every table, Auth, Storage, five Edge Functions (§8) |
| **Google** | Calendar (one calendar the app creates, "RecipeWrangler") and Drive (a folder of weekly backups), by one consent the household gives, both optional |
| **Backups** | A private repo, `PrivateBackup`: nightly database dump, weekly photo mirror, a weekly check that signs in to the live app. The restore runbook is its README |
| **Converter** | Not part of the app. A Claude project loaded with `converter/conversion-instructions.md` turns a web page, photo or text into the recipe format (§3). The app reminds each household when those instructions change |
| **Tests** | An offline harness (`test/`) runs the real page against a stubbed Supabase; CI runs it on every pull request and `offline-harness` is required on `main`. It proves app logic, not the live backend |

**Signing in** (issue #196, 25 Oct 2026). The sign-in screen remembers the email last signed in with, on this device only (`kitchen.loginEmail`), fills it in and puts
the cursor in the password box; the email stays after SIGN OUT, and **Not you? Use another email** forgets it. The app never stores the password: the form
carries `name` and `autocomplete` on each field and is hidden on success, which is what a browser's password manager reads, and in Chrome the sign-in is also
offered to it with `navigator.credentials.store`. The password field is emptied two seconds after the form is hidden, not before. Blocked storage means no
memory, never an error.

**Installing** (21 Nov 2026). The app is an installable web app: `manifest.webmanifest` (name Recipe Wrangler, `display: standalone`, `start_url` and `scope` relative so
they follow the Pages sub-path) and three icons in `icons/` (192 and 512 pixels, and a maskable 512; `icon.svg` is the source). Chrome on Android then offers **Install app**, and the
tablet opens the app full-screen from its own icon; Safari's Add to Home Screen uses `apple-touch-icon.png`. A browser tab is unchanged: same address, same account, same data, and
installing is a choice per device. There is **no service worker** on purpose: Chrome has not required one to install since version 108, offline use is not a goal, and a cache would
fight the version checks that reload a stale page. Installed, the app still needs a connection to open. Not known until seen on a tablet: whether the Google consent (§6.6) returns
to the installed app or to the browser (the household's Job 17 checks it).

**How data moves.** On sign-in the whole library loads into memory; everything afterwards is instant. A change is queued and
written to Supabase in the background, one row at a time. Coming back to a tab re-reads the library, so devices pick up each other's
changes without a reload. Offline use is not a goal, but a short loss of connection loses nothing: the app says it is OFFLINE
and re-sends when it is back. There is no live push between devices.

---

## 3. A recipe

A recipe is **plain text** in `recipes.syntax`; the title, source, servings, tags and the rest are read from that text and
stored beside it for searching. The text is the source of truth.

```
TITLE: My recipe          (also SOURCE:, SOURCE_URL:, IMAGE:, TIME:, SERVINGS:, EQUIPMENT:, TAGS:)
TAGS: course=Main, Vegan
GROUP base:               (ingredients that go in together; the handle is used below)
2 onions, sliced
GROUP finish:
1 lemon, juiced
STAGE:                    (one column of the diagram = one moment in time)
MERGE base -> cooked: soften the onions [10 min]
STAGE:
MERGE cooked, finish -> dish: stir in the lemon and serve [instant]
```

- **Diagram.** Ingredients on the left; each column a moment; boxes merge as things are combined, each with a time. Steps
  with no ingredient go under `STEPS:`; `NOTES:`, `VARIATIONS:`, `STORING:`, `FREEZING:` and `TIPS:` can follow.
- **Rules that matter.** Groups that merge must sit on adjacent rows (order of `GROUP` lines is load-bearing). Anything
  added late gets its own group. Every MERGE ends in a duration: `[8 min]`, `[10-13 min]`, `[1 hr]`, `[instant]`, `[overnight]`.
  An unrecognised bracket is left as label text on purpose. A step that looks after itself once it is going adds `, hands off`
  inside the bracket (`[25 min, hands off]`); hands on is the default, `[overnight]` is hands off by itself, and the mark is not read after
  `[instant]` or without a duration. The box reads `25 MIN · HANDS OFF` and the timeline hatches its bar. The converter writes the mark
  by a rule (waiting 5 minutes or more; occasional stirring from 10 minutes up; never under 5 minutes or on an instant step; a step that is
  prepared and then waits is judged by the wait; pasta or noodles on their own are hands off for 10 minutes or more, or to the packet time; opening the oven once or twice to baste
  does not make a bake hands on; and when unsure it writes nothing, so hands on is what a doubtful step gets).
- **Dividing one thing** (1 Jan 2027, #261): `SPLIT eggs -> yolks, whites: separate the eggs [instant]`, in a STAGE. One GROUP or one step's output
  becomes two or more parts, each used once by a later stage. The ingredient is written once, so shopping and scaling count it once. The app orders
  the rows of such a recipe itself (as written if that works); where no order can work the preview says so in one message. The preview also names a part no step
  uses. Both are advice and a save is never blocked. The converter writes it for an ingredient taken apart between steps and for
  a mixture used in two goes; the same thing measured out twice stays two lines.
- **Courses** are a tag, `course=Breakfast | Main | Side | Dessert | Drink | Bread | Baking | Snack`. Side matters (§5.4).
- **Time.** `TIME:` is free text; one beginning `est.` was worked out by the converter from the steps, and shows **EST.**
- **Ingredient lines** have a standard shape (quantity, unit, name, then a comma and preparation), in British English and
  metric. A set of checks warns when a line is outside it; they advise and never block a save.
- **A recipe can carry** a photo (own storage), a record of how its ingredients compared with its source page, and the photos or
  PDFs it was converted from.

---

## 4. Navigation

Sidebar: **RECIPES · PLANNER · SHOPPING · HISTORY · SETTINGS** (the shortlist is part of the Planner, so it has no row: PLANNER carries its count); the household's **saved views** (§5.1); **NEW RECIPE**; EXPORT DATA, IMPORT DATA, SIGN OUT. **The menu** (issue #200, 26 Oct 2026) is per device,
`kitchen.sidebar`, shown to the stylesheets as `html[data-sb]` before the first paint: **AUTOMATIC** (nothing stored; the folding below) or **ALWAYS HIDDEN**
(`hidden`) or **ALWAYS SHOWN** (`open`), chosen in Settings → APP → MENU or by the **‹** in the brand row on every screen, which always means hidden, and **›** on the rail, which means shown
where it was hidden on purpose and a peek for the screen where the automatic setting folded it. Hidden is the rail; shown cancels every automatic fold. From 861px
up only: the phone's bar across the top stays.

**One look, Modernist**: flat, square, one typeface (Archivo, served from the repository's `fonts/`), red for the main action. Until 10 Dec 2026
a device could choose a second look, **Classic** (paper and plum, rounded), in Settings → APP → STYLE; that setting is gone, every device opens in
Modernist, and a stored `kitchen.style` is cleared at start-up (`docs/PLAN-MODERNIST-ONLY.md`). The Recipes grid has as many columns as fit, at least 240px each. The app is called Recipe Wrangler on screen (issue #199); the backup file's `app: 'Kitchen'` is a format
marker the import and the Drive backup check, and is not a label. Light, dark or follow-the-system (APPEARANCE) is each device's own since
Dec 2026, kept in `kitchen.darkMode`: `household_settings.dark_mode` is no longer written, and is read only once, on a device that has never
stored a choice, as where it starts. The pages beside the app (`help.html`, `privacy.html`, `terms.html`) share `styles/pages.css`: the same
typeface, sizes and colours, and the device's APPEARANCE. The sidebar folds to a rail on the Planner, in cooking mode and on narrow screens, and the
Recipes filters are in a panel.

---

## 5. What each screen does

### 5.1 Recipes
A grid of cards. Search by name, ingredient or note (Enter keeps the word as a quoted chip that searches the same way, so it finds a recipe
that only mentions it). Filters: course (several), source, keyword, **TIME** (up to 15 min to up to 2 hr, read from the card's time; a recipe with no time
it can read is left out), **NOT COOKED IN** (1 month to 1 year: last cooked longer ago than that, or never) and **FAVOURITES ONLY**. A keyword chip matches the recipe's tagged keywords only, exactly and in any
case, and several chips need all of them (issue #201, 25 Oct 2026); a word typed into + ADD that the library has as a keyword becomes that
keyword's chip, and any other word is a quoted one. Choosing a recipe for a Planner day uses the same grid and filters.
Sort: recently added, least cooked, most cooked, recently cooked, A to Z. Each card has **+** (shortlist, turns to ✓) and **☆**
(favourite). Another household's library appears behind a switch at the top when they share with us (§6.8).

**Saved views** (15 Dec 2026). A saved view is a name and a set of filters (course, keyword, kept words, source, sort, time, not cooked in,
favourites; not the typed search, which is kept as a word when the view is saved). They are listed under SAVED VIEWS in the menu, one list per
household, kept in `household_settings.saved_views` (`docs/migrations/add-saved-views.md`). Until a household first changes it the list is the
four the menu always had, now ordinary filters: *Weeknight, under 30 min* (keyword Weeknight, time up to 30 min), *Not cooked in 3 months*
(90 days), *Sunday roasts* (keyword Sunday) and *Favourites*. Choosing one puts on its filters in place of what was on; choosing the one that is on
turns it off. While a view is on, unchanged, the chip row shows it as one chip with its name (its × takes it all off) and the menu shows it on.
The **SAVED VIEW** section at the top of the FILTERS sheet, and a button in the chip row (**SAVE VIEW**, or **EDIT VIEW** while one is on) that
opens it, offer: **SAVE VIEW** under a name for filters that are no view; **RENAME** and **DELETE VIEW** for the view that is on (deleting has
UNDO for ten seconds and leaves the filters on); and, once its filters are changed, **UPDATE** that view or **SAVE AS NEW**. A name must be given
and must differ, in any case, from every other view's. Filters set by hand that are exactly a view's count as that view. Each change writes the
whole list as one column; two devices changing it at once keep the later list. Until the column exists none of this is offered and the menu
shows the four.

### 5.2 Recipe viewer
- The diagram; **tick** a box to tick everything that went into it; ticks last until reload; **RESET TICKS** clears them.
  **Ticking the last column logs the recipe as cooked** and asks which meal (with a note); SKIP logs without one.
- **The diagram is drawn in lanes** (13 Dec 2026). A 4px ink rule runs along the bottom of each lane (a GROUP, then the box it
  became) from the ingredients across every column, and stops at the step that combines it with the lane below. A lane waiting for
  a later step is an open corridor with a dotted line and a chevron before that step, not a grid of empty cells. A step carried
  into later columns is written once, then drawn as a dashed line (its words stay for a screen reader), and counts once in
  `n / N TICKED`. A step that combines two or more steps has a 4px ink bar on its left and bold words; the last column is headed
  LAST STEP. Each column is as wide as its longest step needs (150 to 280px; the last at least 240px). The same in light and dark.
- **A divided ingredient** is one cell across the rows of its parts. Each part is a box headed by its name, and its name is repeated where it waits for
  a later step. The boxes are one step: ticking or un-ticking any of them does all, ticking one also ticks what fed the whole, and what another part goes
  on to is left alone. It counts once in `n / N TICKED`, has one bar on the timeline and one START, on the top box.
- **The timeline strip** above the diagram (hidden in cooking mode until SHOW TIMELINE) draws each step as a bar from the MERGE durations.
  A bar is at least 28 px wide, and an `[instant]` step is a diamond with its name beside it. A hands-off step's bar is hatched, a hands-on one solid. The ruler's last mark ends at the strip's right
  edge, and a middle mark that would collide with its neighbour is left out. **It follows the ticks:** a ticked box greys its bar with a ✓
  (drawn from the boxes as they stand, so it survives a redraw and RESET TICKS clears it), tapping a box flashes its bar, tapping a bar jumps
  to its box. Drawing only: nothing is stored. When the table is wider than the screen, an arrow at its top right says so (not
  in print or PNG).
- **The run sheet** (planning half 23 Oct 2026, running half and timers 24 Oct): the strip is on the clock. **EAT AT**
  (with −15, −5, +5, +15 and NOW) is by default now plus the longest dish up to the next five minutes, and is held for the recipe or group open in this tab only,
  never stored; the ruler reads times of day, every box says `AT 17:20` when its step starts, and START AT gives when the meal begins. **YOUR HANDS**
  is a row above the lanes: solid where a hands-on step runs, red hatched where two do at once (a clash), an outline `free 16 min` where nothing
  needs the cook for six minutes or more (between busy stretches only). **AVOID THE CLASH** moves the later hands-on step, and what feeds it, earlier until
  none overlap, so that dish is ready early. It is **on when a meal opens** unless Settings → APP (AVOID THE CLASH, this device only, on when unset) says
  otherwise (issue #209, 25 Oct 2026); NOW goes back to that, and the button turns it off, and on again, for the meal that is open. The button is shown only
  where the plan without it has a clash, so a meal with none has no button; it is a filled `✓ CLASH AVOIDED · TAP TO UNDO` while it is on, and the heading says
  what moved. An EAT AT left at its default is set later by the minutes avoiding pulls the first start earlier by (`clashStartShift`, `core.js`), rounded as the
  default always is, and the heading says so, so the start stays at now; one the cook has chosen is not moved. A meal opened already on the clock keeps its EAT AT. A one-sentence note under the heading says what the lining-up does (FINISH
  TOGETHER: every dish ready at EAT AT, the shorter ones starting later; START TOGETHER: every dish starting at once, the shorter ones ready earlier),
  and each dish says START AT and READY AT. `THAT TIME HAS PASSED: TAP NOW` shows only for a meal planned for today whose start has gone. Ovens: a thin lane per oven, each step
  that says oven, roast or bake in the setting its recipe's preheat line gives (one °C figure, fan or not; a recipe with none, a range or two is left out
  and named); two dishes at one setting share an oven; a sentence says when more settings are wanted at once than **OVENS** (Settings → APP,
  this device only, 1 when unset) allows. A recipe with no step marked `, hands off` (or `[overnight]`) is left out of YOUR HANDS and AVOID THE CLASH, since every step would count as
  hands on and the clashes would be false; a group names the dishes left out, and a group of only such dishes shows no hands row. An `[instant]` step is never drawn in an oven lane. The controls are left out of print.
  **START COOKING** (24 Oct 2026) starts the run at the real time and fixes EAT AT (a default one at now plus the longest dish at that moment). From then
  each tick of a box is noted with its time (this tab only, never stored; a box ticked before START counts as done at that moment; un-ticking and RESET TICKS
  drop it) and the plan is re-drawn from them (`projectRun`): a step ticked late runs from its planned start to the tick, one ticked before its planned start
  is its own length counted back from the tick, and one ticked along with a later one keeps its planned times, cut short at the tick. Every step not yet done is
  no earlier than planned, no earlier than now, after what feeds it, and never on top of another hands-on step (so an un-avoided clash reads as lateness);
  a step whose planned start has passed and whose feeders are done is running and ends at the later of its planned end and now. The bars, YOUR HANDS, the oven
  rows, each box's `AT` and each dish's START AT and READY AT all read the re-drawn plan; a faint dotted mark shows a step's planned start where it has moved.
  The strip says `On time for 18:30` or `Ready at 18:43, 13 min after 18:30`, a Now line says what is going with its time left and the hands' next step
  (`Hands free for 9 min, then: …`), and a red line is the real time. A clock looks once a second, from the real time each time; it moves the line and the Now
  line in place and redraws only the strip (never the flow table) when the plan has moved a minute. AVOID THE CLASH stays on offer while the planned meal has a
  clash without it. STOP COOKING puts the plan back. The status, Now line, line and marks are left out of print and PNG.
  **START and DONE on a box** (24 Oct 2026): while the run is going each box that is a step of the plan has a START button (a 44px target; none on a step with no
  length, a step already done, a prep box or a carried-across box). Pressing it notes the time (`state.cook.starts[recipeId][handle]`, this tab only) and the box
  reads `STARTED 09:14` with DONE, which is the tick (tapping the box does the same). A step with a start is running from it, even before its planned start or before
  what feeds it (the cook's word); once ticked it is drawn from the start to the tick; un-ticking it puts it back as running; RESET TICKS and STOP COOKING clear
  the starts. The buttons are left out of print and PNG. A run belongs to the recipe or group open (opening
  another ends it) and lasts until reload.
  **Timers** (24 Oct 2026): a started step with a fixed length counts down on its box (`STARTED 09:14 · 8:34 LEFT`), from the minute START was pressed and the
  clock (`stepTimer`, core.js; never by adding up ticks, so a tab that was asleep is right on waking). A step that looks after itself and has a length reads
  START TIMER instead of START. At zero, once for each start of each step: one Web Audio chime (made and resumed in the START or START COOKING tap), one vibration where
  the device has it, the box reads TIME'S UP, DONE pulses (a solid colour under reduced motion), the Now line begins `Time's up: <step>.` and a message names the step
  (and the dish, in a group). A range is due at its **short** end and reads CHECK IT, DONE staying until pressed. A step with no length to count (until done,
  overnight) has no countdown. Rung while the recipe or group is open on screen; nothing is stored or written; no sound setting.
- **COOK FOR** rescales for this time only (2, 4, 6, 8 or any number); nothing is saved. Tin sizes never scale. Liquids change unit
  as they scale (teaspoons under 15 ml, tablespoons under 50 ml, ml from 50 ml); weighed liquids stay in grams.
- **COOKING MODE** keeps the screen awake, hides what is not needed at the hob and folds the sidebar. **SHOW TIMELINE** brings the
  overview back.
- **PREPARATION** (Settings → APP, per device): "2 leeks, thinly sliced" can be drawn as its own step, *Thinly slice the leeks*.
- **The head** (Stage 6 of the house-style plan, Dec 2026): ← ALL RECIPES; the title with its ticks beside it; the meta line, source chip,
  SERVE WITH and OFTEN WITH; then one row: COOKING MODE, ☆ FAVOURITE, + SHORTLIST, RESET TICKS, **MORE ▾** and COOK FOR (2, 4, 6, 8, or a number
  typed in, with GO shown while there is one and RESET while the recipe is scaled). MORE is a menu of **SHOPPING LIST** for this recipe alone,
  **EDIT**, **EXPORT PNG**, **PRINT / A4 PDF** and **DELETE** (which deletes its cooking history and notes): the arrow keys move through it,
  Esc closes it, and focus goes back to MORE. Cooking mode hides MORE and COOK FOR and keeps RESET TICKS. The printout and the PNG keep the
  flow's own title.
- **A line a swap applies to** has a red bar down its left edge, its name in bold and a **⇄ SWAP** tag (19 Dec 2026); the tag only says a swap
  exists, and tapping it ticks the line. Ticked, the bar and tag go grey. The printout and the PNG show the same.
- **ALWAYS USE swaps** (19 Dec 2026): a swap ticked ALWAYS USE is applied to the recipe as it is cooked, in this viewer and the Group Viewer, by
  `applyAlwaysSwaps` in `core.js`, before scaling. A line the list would call by the swap's name (the ⇄ SWAP match) takes the replacement in place
  of its name, keeping a count word in front and everything after the name, its amount multiplied by the ratio; a step (MERGE words and STEPS)
  says the replacement where it names the ingredient as the line, the swap or the list did, or by the name's last word unless that is a mixture
  word or another ingredient's last word; NOTES are left. The line is marked with a black bar, the name in 600, a solid **⇄ SWAPPED** tag and
  "instead of …", and the step's word is underlined. A bar above says what was changed and lists any line left that still has a swap's word in
  its name ("Not changed, check"); **SHOW ORIGINAL** / **SHOW SWAPS** switch for this visit only. The stored text is never changed: EDIT
  (which says how many lines the swaps change), COMPARE WITH SOURCE, the export and every save read it. Absent until
  `docs/migrations/add-swaps-always-use.md` is in.
- **Also here:** substitution recommendations (the household's swaps that apply; ALWAYS USE ones first, as made); dated **COOKING NOTES** (ADD A NOTE, FOLD INTO
  NOTES); source chips (compared with its page or not) and SOURCE PHOTO.
- **SERVE WITH** and **OFTEN WITH** (§5.4).

### 5.3 Add or edit a recipe
**NEW RECIPE** opens one form: paste a converted recipe (it is read at once) or WRITE ONE BY HAND.
- **WHAT THE APP READ** and advice checks sit below; nothing stops a save. Source and servings are needed.
- **COMPARE WITH SOURCE** reads the web page's own ingredient list and sets it beside the recipe's: grouped by kind of difference
  (missing, extra, more, less, different word), biggest first, an ingredient on several lines shown once with their sum. If the site
  refuses, paste its list in. **VALIDATE INGREDIENT LIST** records that it was checked. A page that repeats whole amounts under each
  step is detected and said.
- **ADD PHOTO OR PDF** keeps the page the recipe came from (private storage); **CHECKED AGAINST THE PHOTO** records the check.
  **UPLOAD PHOTO** gives the card a picture from the device. A web photo is copied into our own storage on save.
- **Several at once** (issue #197, 26 Oct 2026; there is no ADD SEVERAL button any more): pasting text with more than one `TITLE:` recipe into NEW RECIPE, or
  choosing a file with **CHOOSE A FILE OF RECIPES** (adding only, never editing), closes the form and opens the **review** ("Add several recipes"),
  already read, with the cursor on its summary: each is ticked, held back (no source, servings or steps), or flagged as a likely duplicate; only new
  recipes are added, never changes to existing ones, and nothing is written until ADD. A file or paste of one recipe stays in the form; a file with none says so.
- Reviewing as you add or edit: a section shows ingredient names new to the library, the aisle each will land in, near matches already in
  the library, and a duplicate check on the source link. A name that lands in Other gets an aisle pick, whether it is new or already in
  the library (a recipe opened to edit is left out of the library, so a name another recipe also uses counts as known): the pick is
  saved at once with UNDO. Known names that are placed stay a count. (Issue #203, 24 Oct 2026.)

### 5.4 Cooking several dishes together
On the Planner, **GROUP SOME TOGETHER** → **GROUP SELECTED** makes dishes of one day a group, drawn as one ruled box headed **COOKED TOGETHER** (with UNGROUP) holding its dishes; the bar opens it as one **Group Viewer**: a
timeline with a lane per dish and each diagram below. **START TOGETHER** starts everything at once; **FINISH TOGETHER** lines
dishes up to be ready together, each saying when to start (START AT 17:35, as a time of day since the run sheet). A group with a Side opens in FINISH TOGETHER. Each dish's lane is headed by its name and colour, its bars are matched to its own diagram
only (two dishes can share a handle name), and the strip's heading wraps at phone width. A dish's name is shown once, in its header (colour, name, SERVES, its
buttons), and not again above its diagram (issue #192, 25 Oct 2026); its `3 / 19 TICKED` count sits in that header.
- **SERVE WITH:** a recipe that says "serve with rice or naan" (or an ingredient "…, to serve") is matched to Side recipes whose
  title or keyword has that word; the viewer and the Planner offer them, and a tap adds the side to the day and groups it.
- **OFTEN WITH:** recipes previously grouped with this dish, any course, offered the same way.
- UNGROUP separates a group; the dishes stay on the day.

### 5.5 Planner
The next 14 days, rolling, in weeks. **PREVIOUS 3 DAYS**, in the Planner's heading row (under the title **Planner**, whose line says the fortnight's dates and that it rolls forward each morning), opens an **EARLIER** band above today (issue #223, 1 Nov 2026): the last three days, **3 MORE** for
three more each time (up to 15) and **HIDE**; closed each time the Planner is left, never stored. A past day is read-only: its dishes with their headcount, tap a title to open the
recipe, **COOKED ✓** (the same log as today's, for that day), and **ADD TO TODAY**, which puts the dish on today at that day's headcount (as to cook, whatever it was) and leaves
the past day as it was. No ×, CHOOSE A RECIPE, + OTHER, SERVES, calendar or grouping controls, and a selected shortlist item cannot be put on it. The shopping list, the calendar and the
sidebar's counts read the 14 days from today (`dayList()`) and never the band. Past days' plans are kept in the database (`planner_days` is never pruned). Per day:
- A pick made while choosing for a day clears the search box and the words kept with Enter during that choosing (issue #252); other filters stay.
- **CHOOSE A RECIPE** on an empty day, which is one line: its weekday and date side by side, then CHOOSE A RECIPE and + OTHER. On a phone a
  later week with nothing on any day folds to one row, **SHOW N EMPTY DAYS** (this tab only); not this week, nor while a shortlisted dish or
  INSPIRE ME's week is waiting to be put on a day. On a planned day Modernist has one **+ ADD**, which opens where it stands into **A RECIPE** and **OTHER**
  with a × to close it (`state.addOpenDate`, one day at a time, this tab only). **MARK DAY AWAY**; **SERVES** (people for that dish on that day: the shopping list and the
  recipe opened from the Planner follow it); **×** takes a dish off, with a 10-second **UNDO**.
- **TO COOK / COOK AHEAD / PRE-MADE** (issue #221): a dish defaults to TO COOK. Tapping its pill opens a chooser of the three.
  PRE-MADE (with a meal) means "already cooked, from the freezer": it leaves the shopping list and goes into the diary by itself on
  its day, and does not count towards last cooked or the streak. COOK AHEAD means "cooked on this day to be eaten on another": it stays
  on the shopping list, counts as cooking when logged (last cooked, times cooked, the streak, STATS) and is never in the food diary.
  A dish is one of the three. Until `docs/migrations/add-cook-ahead.md` is applied the pill is the old two-way TO COOK / PRE-MADE switch.
- **COOKED ✓** (today's dishes): logs it as if the recipe had been finished. On a COOK AHEAD dish it logs a cooked-ahead row
  (`recipe_logs.cook_ahead`) and asks no meal; finishing the recipe's flow does the same. It then reads ✓ COOKED AHEAD, and tapping that,
  after a question, deletes that log row and takes the date out of the recipe's history.
- **+ OTHER:** an entry that is not a recipe (takeaway, meal out, leftovers) with an optional meal, tagged AD HOC. It is the same
  diary entry History's + ENTRY makes. Not on the shopping list. Since 20 Dec 2026 it has a bell of its own, once the calendar is connected and
  `docs/migrations/add-adhoc-calendar.md` is applied: **off** when made, which means it is not in the calendar; tapped **on**, it is in the day's
  calendar event with the reminder the evening before (`recipe_logs.calendar_remind`). The bell stands on its own, on a day with recipes or
  without, and adding or removing a recipe does not move it; IN CALENDAR switched off on a day turns its ad-hoc bells off with the rest.
  The automatic toggles never switch it on. A past day shows no bell.
- **Calendar buttons** (§6.6): IN CALENDAR, REMIND ME per meal, ADD THE WEEK. Since 12 Nov 2026 the first two are icons: the day's IN CALENDAR
  under its date (a calendar with a tick, or with a plus when off) and a bell in front of the dish it reminds for (a stroke through it when off). A day
  with one meal has its bell on the first dish; a group's bell, whether it is the day's one meal or one of several, is on its COOKED TOGETHER bar. Every loose
  dish of a day keeps the bell's place, empty or not, so the names line up. Each icon carries its words (IN CALENDAR, REMIND ME), unseen but read aloud, and its `data-action`.
- **How a dish's line is drawn** (12 Nov 2026): SERVES as the recipe is written and TO COOK are underlined words, and a box means a change
  (another number of people, COOK AHEAD, PRE-MADE). Where the day is at least 460px wide (a container query on the day, since the shortlist open or folded
  changes it) the course, time, SERVES and state stand in columns that line up from dish to dish; a narrower day and a phone keep one wrapping line.
- The **shortlist** panel: tap a recipe or note, then tap a day. A note becomes an ad-hoc entry on that day. On a phone it comes before the days,
  under the title, as a row of chips; the shopping list is then a bar held at the foot of the screen with **VIEW THE LIST**.
- **INSPIRE ME** (11 Nov 2026; feeding the shortlist since 12 Nov): suggestions from the household's own Mains. One button, in the shortlist's column under the idea
  box (not in the heading, not on the days); its panel opens above the days, at their full width, and on a phone, where the shortlist is above the days, pressing the
  button brings the panel into view. Chips, each with the number of recipes that fit with the
  others as they are (greyed at none): **ONE MEAL** or **3 OPTIONS**; **PROTEIN**, any of the families the library has (Chicken, Turkey, Duck, Beef, Lamb, Pork,
  Game, Fish, Veg; fish, prawns and seafood are one); **ANY**, **POPULAR** (a favourite, or the top fifth by times cooked of those cooked twice or more),
  **NOT LATELY** (cooked, and not in the last 60 days) or **NEVER TRIED**; and behind **MORE CHOICES** a time limit (30 MIN, 1 HOUR), **LOW EFFORT** (hands-on
  minutes at or under Settings → APP → LOW EFFORT MEANS, 10 unless set; a recipe with no hands-off mark is judged by its whole time), **FREEZES WELL** (it has a
  `FREEZING:` section) and the library's keywords. A recipe's main protein is a protein keyword if it has one, else the heaviest meat or fish in its ingredient
  lines, else Veg (`mainProtein`, `core.js`). Never suggested: a recipe on the 14 days, one on the shortlist, one cooked in the last 14 days (unless POPULAR), one passed over with
  **ANOTHER** / **ANOTHER 3** (until a choice changes or **START AGAIN**). The choice among what fits is weighted chance. A card has **ADD TO SHORTLIST** and **OPEN**.
  ADD TO SHORTLIST is the only write, the one-row shortlist save **+** makes anywhere else: the dish leaves the panel and waits on the shortlist, and is planned from
  there as anything on it is (tap it, tap a day). The plan, the shopping list and the calendar are untouched by INSPIRE ME's suggestions. The choices last while the tab is open and are not stored.
  **A WEEK** (the same day) plans a whole week: **THIS WEEK** or **NEXT WEEK**, the Planner's two weeks from today on (the number on each is its empty days), and a Main is
  proposed on every empty day (`suggestWeek`, `core.js`). A day with a dish, or marked away, is left alone, and what is planned counts. PROTEIN becomes **AT LEAST**: a
  counter for each family, 0 to 7, and a week meets every one it can; where the library has too few (or there are fewer empty days than the counts add up to) it fills the
  days it can and says how many it found, never leaving a day empty for want of a rule. Never the same protein on two days running (a planned neighbour counts) and never
  two dishes of one style (`DISH_STYLES`, the meal-base keywords) while there is a way to avoid it; the style rule gives way first, then the neighbour rule, and the panel says
  when one did. ANY, POPULAR, NOT LATELY, NEVER TRIED and MORE CHOICES apply as for one meal. The proposals are drawn on the days, dashed and marked PROPOSED, and are not in the
  plan: each has **SWAP** (a different dish for that day only, with the others standing as planned) and **×** (leave that day empty), and the panel has **ADD ALL**,
  **ALL TO SHORTLIST**, **ANOTHER WEEK** (a fresh draw, never repeating the last unless it has run out) and **CANCEL** (writes nothing; **PROPOSE A WEEK** then draws again).
  ADD ALL is one plan-row save for each day, as adding that dish by hand is, and offers one **UNDO** (about thirty seconds) that takes them all off again, leaving any day
  changed since as it is. ALL TO SHORTLIST is one shortlist-row save for each dish and nothing on the days: the dishes without the order.
  **FUTURE WEEK** (12 Nov 2026) is the third week choice, beside THIS WEEK and NEXT WEEK: a fresh week for the shortlist. It does not look at the Planner (what is
  planned does not exclude a dish, and nothing is drawn on the days); it still leaves out a recipe on the shortlist and one cooked in the last 14 days (unless POPULAR), and
  keeps the AT LEAST counts, the filters and one dish of each style. Seven dishes are listed in the panel, each with **SWAP** and **×**; with no day order the neighbour rule is
  not applied (`suggestWeek`'s `anyOrder`, `core.js`), so a protein may be beside itself. Its only way out is **ALL TO SHORTLIST** (no ADD ALL, there being no days); × drops that
  dish, and ANOTHER WEEK draws a whole week again, never repeating what it has just shown unless it has run out. Nothing is written until ALL TO SHORTLIST. A proposal for a day that has since been
  planned by hand or marked away is dropped. Whether dishes that share a fresh ingredient should be preferred was built and measured (it saved about one fresh ingredient in
  28) and left out: issue #234.

### 5.6 Shortlist
Ideas waiting for a day: recipes added with **+** or accepted from **INSPIRE ME** (§5.5), whose button is here, and free-text notes for things with no recipe yet.

### 5.7 Shopping
Adds up every ingredient the week's planned dishes need, scaled to each day's SERVES, sorted into aisles
(Produce, Meat & Fish, Dairy & Eggs, Pantry, Spices & Seasoning, Frozen, Other). This week, next week or both (own ticks).
- Same ingredient from different recipes is merged by the ingredient dictionary and the household's word matches; spoons and ml of
  one liquid add (`145 ml (100 ml + 3 tbsp)`); PRE-MADE dishes contribute nothing.
- **Ticks** show on every device; HIDE TICKED, CLEAR TICKS. **PRINT / A4 PDF** and **EXPORT PNG** leave out ticked items.
- **AUDIT** (a mode): per row, **MERGE WITH…** and an aisle picker with UNDO, and "Same as …?" questions (MERGE / KEEP APART).
- **Extras** (issue #241, 15 Nov 2026): things to buy that no recipe asks for. **ADD AN ITEM** on the Shopping screen takes a name, an optional amount in
  free words (never added up) and an aisle: the food aisles, then Household, Health & Toiletries and Pets (extras only, drawn after Frozen), or Other when none
  is chosen. An extra is its own row, marked **ADDED** where a recipe row names its recipes, beside any recipe row of the same name and never joined to it. It
  is on every week's list and on BOTH WEEKS until ticked; its tick is its own (`shopping_extras.ticked_at`), shown on every device, and never a row in
  `shopping_checked`. **CLEAR TICKS** removes ticked extras, saying so first; **×** removes one. HIDE TICKED, print and the PNG treat it as any row; AUDIT
  offers it no tools; a one-recipe list has none. The sidebar's count includes them. **REGULARS** (15 Nov 2026): **REGULAR** on an extra's row keeps a
  regular of that name, a row of its own with `regular` set that is never drawn on the list or ticked; the **REGULARS** button beside ADD AN ITEM lists them, each
  a button that adds an ordinary extra with the regular's aisle and amount (or reads ON THE LIST while an unticked extra of that name is there), with **ADD ALL**
  when two or more are off the list and **×** to forget one. Nothing joins the list by itself. Names match whatever the capitals. **As you type**, the name box
  offers up to eight matches from two letters on: regulars first, then the dictionary's names with the aisle the list would give them (the household's own aisle
  winning); picking one fills the name, the aisle and a regular's amount and adds nothing. A name the app knows exactly, added with no aisle chosen, takes that
  aisle. **The remembered aisle** (15 Nov 2026): adding an extra with an aisle chosen keeps that aisle for the name in `shopping_extra_aisles`, one row per name
  for the household (the key in small letters, the name as last typed), unless the dictionary already puts that exact name there; a later choice replaces it. A
  remembered name is offered as you type, after the regulars and before the dictionary's, and is where the item goes when no aisle is chosen. A tap under
  REGULARS and an add with no aisle chosen remember nothing. It is never written to `aisle_overrides`, so a recipe's row is not moved. Absent, with extras
  as before, where that table has not been created. In EXPORT DATA and IMPORT DATA. EXPORT DATA and IMPORT DATA carry them. Absent, with the screen as it
  was, where the `shopping_extras` table has not been created.
- **POSSIBLE SWAPS** lists the household's saved substitutions, not those ticked ALWAYS USE: those are already applied to every recipe on the
  list (§5.2), so the row is the replacement, scaled, with "Swapped: instead of …", and a row that still has the swapped word in its name says
  "Not swapped, check". SHOW ORIGINAL never reaches the list.
- Per-recipe list from the viewer is separate and its ticks stay on the device.

### 5.8 History and the food diary
A month calendar of what was eaten, Monday to Sunday whatever WEEK STARTS ON says, with Saturday and Sunday lightly shaded in both
styles (issue #212, 25 Oct 2026); MOST COOKED BY DAY OF WEEK runs in the same order. Cooked recipes arrive by ticking the last column or COOKED ✓; PRE-MADE meals arrive by
themselves, marked FROM THE FREEZER; a dish cooked ahead is not here (it counts in STATS, not in the diary); **+ ENTRY** adds anything with no recipe, and logs a missed meal (issue #249, 25 Nov 2026): from History (not the Planner's + OTHER) WHAT WAS IT
also offers the household's recipe titles (in the app's own list, as the ingredient boxes' since 25 Nov: a `<datalist>`'s filtered list had no background on the tablet), and a name matching one whole, in any case, is logged against that recipe on the chosen date with a choice of **COOKED**
(the default; as COOKED ✓: in the diary and the recipe's history, so last cooked, times cooked, the streak and STATS), **FROM THE FREEZER** (a pre-made row: in the diary,
not the history) or **COOKED AHEAD** (a cooked-ahead row: in the history, not the diary, and no meal); the last two only where their columns exist. A day after today is
refused, as is a second COOKED or COOKED AHEAD where the history already holds that day, or a second freezer row for that recipe and day. Nothing is written to the Planner. REMOVE deletes an entry (for a freezer meal it also
turns PRE-MADE off on the Planner). **CSV** exports the diary; **STATS** gives totals, the streak and most-cooked, MOST COOKED BY DAY OF WEEK, and TOP TEN COOKED MEALS (the ten recipes with the most entries in their history, any day, ties A to Z; 18 Dec 2026).

### 5.9 Settings (four tabs)
- **INGREDIENTS:** INGREDIENT LOOKUP (how the list names something and its aisle); **WORD MATCHES** (two words are one
  ingredient); **SHOPPING AISLES** (move an ingredient's aisle; it opens with **IN OTHER NOW**, every name the list puts in Other,
  most used first with how many recipes use it, each with an aisle picker that sets the aisle at once, 31 Oct 2026; the search box
  narrows it too, and it is absent where the aisles table has not been created); **SWAPS** (each with **ALWAYS USE** once its column is in, and a
  note that it matches names only); the DICTIONARY. Lists fold and remember it per device.
- **LIBRARY:** **CHECK ALL AGAINST SOURCES** (31 Oct 2026): **CHECK ALL** reads, one at a time, the source page of every recipe with an https link
  and no fresh comparison (none, or made before its ingredient lines changed), runs it through the same `sourceFidelity` as COMPARE WITH SOURCE and records
  it as `route: "function"`. Exact match (no difference and no soft note) is recorded **validated**; anything else is recorded not validated and listed
  with OPEN; a page the function cannot read writes nothing and is listed; a recipe edited while its page was read is skipped. **STOP** ends it after the page
  in hand, and three failures to reach the function in a row end it. The write is an update of `source_check` on that one row; recipe text is never changed;
  **READ BY CHAT** (1 Nov 2026) is the same for the pages the function cannot read (most sites refuse it with a 403): **COPY PROMPT** freezes the next 8 waiting
  recipes and copies a prompt of their numbered titles and links (never recipe lines) for the household's own Claude chat; the chat's reply is pasted into the
  box and **READ REPLY** reads it by the number on each block, compares each list as CHECK ALL does and records it as `route: "chat"`, validated only on an exact
  match and never when the chat said it read only part of the page. A recipe the chat could not read, or left out, writes nothing and is not offered again that
  session. A list far shorter or longer than the recipe's is flagged; the viewer's chip says a chat read the list. On both CHECK ALL's list and READ BY CHAT's, **OPEN** on a recipe recorded with differences opens its Edit form with that list already set against the recipe (a chat's also in the paste box), and a recipe leaves either list once it is validated or compared clean, so the lists show only what is still to look at (1 Nov 2026). `buildSourcePrompt`, `parseSourceReply` and
  `replyLengthOff` are in `core.js`;
  **LIBRARY CHECK** (recipes not yet compared with their source, and recipes writing one ingredient on several lines);
  tidy SOURCES and KEYWORDS; **RECIPE PHOTOS** (RE-HOST EXTERNAL IMAGES, CHECK STORED IMAGES).
- **APP:** week start day for the Planner and the shopping list (default Friday; History always starts on Monday), APPEARANCE (light, dark or follow the device, per device), MENU (automatic, always shown or always hidden, per device), PREPARATION, OVENS (how many this kitchen has, per device), LOW EFFORT MEANS (5, 10, 15, 20 or 30 minutes hands on for INSPIRE ME, per device, `kitchen.lowEffort`), AVOID THE CLASH (on or off when a meal opens, per device), Google Calendar (§6.6),
  BACKUP TO GOOGLE DRIVE, RECIPE SHARING.
- **HELP:** the guide (`help.html`), the app's version and what changed lately, quick answers, and **REPORT A BUG OR AN IDEA** (issue #198):
  BUG or IDEA, a title and some words, then **OPEN ON GITHUB ↗** opens GitHub's "new issue" page already filled in (the title prefixed `Bug: `
  or `Idea: `, the `bug` or `enhancement` label, the words, and the app's versions, look, screen size and browser). The person sends it from GitHub, as themselves:
  the app holds no token and writes nothing. Disabled until there is a title; too long for an address is refused, not cut.

---

## 6. Behaviours that cut across screens

1. **Scaling.** Done on the recipe text (`scaleRecipeSyntax`) from a target ÷ base multiplier; a quantity reader understands
   fractions, ranges and the unit forms; scaled liquids switch unit at 15 and 50 ml.
2. **Ingredient naming.** One dictionary in `core.js` (generated into `converter/ingredient-names.md`) gives every ingredient a name,
   spellings that count as it, an aisle and how a line is counted. The shopping key is the name alone, so **a change to how
   ingredients are named re-keys the household's ticks**.
3. **Source check.** A recipe's ingredients can be compared with its web page's; the result (counts, route, date) is stored on
   the recipe and shown as a chip. Settings → LIBRARY → CHECK ALL does it for every recipe with a link and no fresh comparison, and READ BY CHAT for the pages the app cannot read (§5.9).
4. **Images.** Photos live in Supabase Storage. Saving a recipe with a web photo asks `rehost-images` to copy it into our storage;
   a device photo is shrunk and uploaded at save. Source photos/PDFs go to a private bucket.
5. **Write safety.** One row per write; a failed write is kept and retried; a refresh never overwrites anything unsaved.
6. **Google Calendar.** Optional. A planned day becomes an all-day event listing its dishes in a "RecipeWrangler" calendar; **REMIND
   ME** adds a reminder at 20:00 the evening before (for the freezer); with more than one meal a day, a reminder per meal; an ad-hoc
   entry with its bell on (§5.5) joins the day's reminder event by name; two
   Settings toggles do both automatically (reminders for Main-course meals and freezer dishes); DISCONNECT leaves the calendar in
   place. The Google token is kept in Supabase Vault, outside the nightly backup.
7. **Drive backup.** Weekly and on demand, the same file as EXPORT DATA into the connecting account's Drive; the last 8 are kept.
8. **Sharing.** A household can let another browse its recipes, read-only; **ADD TO OUR RECIPES** makes an independent copy. Only
   recipes are visible, never plans, diary, notes, shopping or calendar. Each side switches it on for itself, by email.
9. **Versions.** The app has a date version; a new one is announced by an UPDATE bar (RELOAD). When the converter instructions change,
   each household sees a CONVERTER bar until someone taps DONE.
10. **Help.** `help.html` names every button exactly as it reads and is checked against the app by a test. Reports of bugs and ideas leave the app only as
    a link the person opens and submits on GitHub; the facts added to one hold no recipe, household or account data.
11. **Look and feel rules that stand.** Everything pressed with a thumb is at least 44 px tall; text meets 4.5:1 contrast on the surface
    it sits on; there is one type scale and one corner radius per style; step text is flush left; keyboard focus is always visible.
    Colours come from tokens, per theme, so light and dark both work.
12. **Eaten is not cooked, and cooked is not eaten.** A meal from the freezer is logged in the diary on its day but does not change "last cooked",
    times cooked or the streak, and a PRE-MADE dish is not on the shopping list. A dish cooked ahead is the reverse: it changes them when logged, is
    on the shopping list, and is not in the diary (the History calendar, its day detail and the diary CSV leave it out; EXPORT DATA keeps it).
13. **One key, one home, per fact held about an ingredient.** Word matches, aisle overrides, swaps and the dictionary row each have one
    key and one place in Settings; only the naming facts re-key ticks.

---

## 7. Data

Each row of a household's data carries `household_id`; row-level security restricts everything by it.

| Table | Holds |
| --- | --- |
| `recipes` | The library: `syntax` (the recipe) plus derived columns, `source_check`, `source_photos`, `copied_from` |
| `recipe_logs` | The diary: one row per cooked or eaten meal, with meal type, `premade`, `cook_ahead` (cooking that is not a meal: in a recipe's history, not in the diary), a note. Deleted with its recipe |
| `recipe_notes` | Dated cooking notes |
| `planner_days` | One row per day: recipe ids with parallel servings, premade and cook_ahead, calendar flags, per-meal reminder slots |
| `meal_groups` | Dishes cooked together on a day |
| `shortlist_items` | Recipes and notes waiting for a day |
| `shopping_checked` | Ticked items by week and key |
| `aliases` | Word matches (and "keep apart" decisions) |
| `aisle_overrides` | The household's aisle for an ingredient |
| `shopping_extras` | Things to buy that no recipe asks for, each with its aisle, optional amount and own tick |
| `shopping_extra_aisles` | The aisle last chosen for an added item's name |
| `ingredient_swaps` | Substitutions with a scaling ratio |
| `keywords` | The tag vocabulary |
| `household_settings` | Week start, appearance, calendar toggles and reminder time, converter version confirmed |
| `households`, `household_members` | Identity |
| `recipe_shares` | Who may browse whose recipes |
| `calendar_connections` | Per household: connected, account, calendar, last sync, last error, Drive folder and backup status |
| `private.calendar_oauth_states` | One-time values for Google's consent step; no API role can read it |

Storage: `recipe-images` (public-read by path, writes by household folder) and `recipe-sources` (private).
*(16 tables in `public` and 1 in `private` on 12 Oct; recheck `docs/INFRASTRUCTURE.md` before relying on the count.)*

---

## 8. Edge Functions

| Function | Job |
| --- | --- |
| `rehost-images` | Copies a web photo into our storage, after checking the address and that the file is a whole image; also the sweep behind the two Settings buttons |
| `source-ingredients` | Reads a recipe page's own ingredient list for COMPARE WITH SOURCE (read-only) |
| `calendar-auth` | Google consent, token storage in Vault, DISCONNECT |
| `calendar-sync` | Creates, updates and removes calendar events from the plan |
| `drive-backup` | Saves the export file to Drive weekly and on demand |

The household deploys these by hand from the dashboard; a session does not.

---

## 9. Rules the app keeps

- Recipe, plan and diary data never go in the public repo; credentials never go in either repo.
- Nothing is deleted or lost without a tap: the preview's checks advise, a save is never blocked, a removal can be undone where it can.
- **Undo, not "are you sure?"** (Stage 7, Dec 2026). What can be put back happens at once, with **UNDO** in the toast for ten seconds:
  ungroup, × on an ad-hoc entry, ✓ COOKED AHEAD taken out, unticking a recipe's list, FORGET on a word match. What cannot be put back asks
  first in the house dialog (`askConfirm`: a heading, a line, CANCEL and the action as its button, red for a deletion): deleting a recipe or a
  swap or a keyword, merging sources or keywords, IMPORT DATA, a week start that clears ticks, History's REMOVE, CLEAR TICKS, disconnecting
  Google Calendar, and STOP SHARING (which only a new invitation by email could undo). The browser's `confirm()` and `alert()` are not used;
  SERVES on a Planner day still asks with `prompt()`.
- **One way an overlay behaves.** Every dialog and sheet (`.modal-overlay`, `.filter-sheet`) takes the focus when it opens, makes the page
  behind it `inert`, closes on Esc, its × or CANCEL, or a tap on the backdrop, and gives the focus back to what opened it.
- **Dates are written one way**, by `ukDate` in `core.js`, never by the browser: 22 Sep, 22 Sep 2025 (another year), Tue 22 Sep, December 2026;
  in a label's capitals, 22 SEP.
- An ordinary action writes one row. Whole-table replacement exists only for IMPORT DATA.
- A recipe is changed in place, never deleted and re-inserted (its history would cascade away).
- `main` is production: nothing merges without green tests, and the household decides when.
- A schema change is applied by the household first; the app must run without it until then.
- Text is British English and metric.

---

## 10. Not built (so nobody assumes it is)

- Offline-first editing or live multi-device sync (a refresh on return is the whole story).
- Self-service sign-up or household creation (done by hand with SQL; `docs/ONBOARDING.md`).
- A freezer stock count, or marking a planned meal "didn't happen" (left for later in the food-diary plan).
- A staging site: previews are parked (issue #100).

*Some of these are the household's choice rather than gaps. The Build Brief (`docs/BUILD-BRIEF.md`) records what was decided and why, and its
reference codes (S1, P3, R4, H1 …) are used in code comments.*

---

## 11. Keeping this document true

A change the household will notice updates, in the same pull request: `changelog.json` (what changed), `help.html` (how to use it,
with buttons named as they read), and **the matching section of this file** (what the app now does). A new screen, setting, table
or Edge Function is not finished until §5 to §8 say so. Take dates from `date -u` and say what you checked; leave out check counts.
