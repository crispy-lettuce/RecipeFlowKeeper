# Plan: one style (Modernist), and the design review's fixes

A working file with an end (`CLAUDE.md`, "How the documents are kept"). Written 10 Dec 2026, after a design review of the app
against the household's Modernist house style (the design system the household keeps for its apps) and a set of mockups of the
fixes. The household asked the same day for Classic to be retired and for every fix in the review and the mockups to be made, on
one branch (`claude/modest-knuth-5s3sc9`). The PR that closes this plan updates `docs/SPEC.md` and deletes this file.

## 1. What is asked, and what was decided (10 Dec 2026)

1. **Retire Classic.** Modernist becomes the only style. Settings → APP → STYLE goes. A device that chose Classic opens in
   Modernist. Decided knowing that one report was sent from Classic on 21 Nov (#246) against six from Modernist.
2. **Make the app follow the house style** where the review found it does not (§4, stages 4 to 8).
3. **Build what the mockups show**, including four changes of behaviour the household accepted:
   - SHORTLIST leaves the menu; its count moves onto PLANNER, and the shortlist is reached from the Planner.
   - On a phone, the Planner shows the shortlist first and folds a week with nothing planned to one row.
   - The recipe viewer keeps COOKING MODE, FAVOURITE and + SHORTLIST in its toolbar; the rest go under **MORE**.
   - The Planner's one red button is VIEW THE LIST (the shopping block becomes a section card).
4. **Appearance becomes a choice per device**, like the menu and (until now) the style. Today it is shared by the household
   through `household_settings.dark_mode`. The column stays and is no longer read or written: no schema change.

Kept as it is, because the house style already records it as this app's own: the current menu row on `accent-wash` with a red
label, and controls in CAPITALS.

## 2. What is there (measured 10 Dec 2026, `main` at `bc9895d`)

- **Classic is the base, Modernist a layer on it.** `index.html`'s first `<style>` (about 1,900 lines) lays out every screen;
  `styles/modernist.css` (about 1,500 lines) re-points Classic's variables (its "bridge") and redraws on top, every selector
  scoped `[data-style="modernist"]`. A `.mod-only` rule in `<style id="style-base">` hides what only Modernist draws.
- **20 places in `index.html` ask `currentStyle()`**, several of them (`const mod = …`) branching many times inside a render
  function. `core.js` reads Classic's `PALETTE` for the flow table's colours.
- **The tests:** `test/build.js` makes the test copy open in Classic unless a test says otherwise, because most of
  `test/smoke.js` was written for Classic. Classic is named in `smoke.js` over a hundred times, in about a dozen pairs of
  "Classic, then Modernist" checks and in the lints of `test/core.test.js` that keep the two apart.
- **Docs and pages:** `help.html`, `privacy.html` and `terms.html` are drawn in Classic's look and load IBM Plex. `docs/SPEC.md`
  describes both styles; `docs/HOUSEHOLD-JOBS.md` has a step that switches to Classic.
- **The review's measurements** (Modernist, the test copy, 1180×820, light and dark): on the Planner 115 of 124 text elements
  are weight 800; the viewer shows four red fills; about half the padding, margin and gap values in `modernist.css` are off the
  4/8/12/16/24/32 scale and `--space-*` is never used; type is set at 9, 10, 12, 19, 20, 22, 24, 26, 30, 36, 40, 46 and 76px as
  well as the scale; weights 500 and 700 appear; 19 `confirm()` and 6 `alert()` calls; the menu bar on a phone is 952px wide in
  390px; `formatDate` leaves the format to the browser; `<html lang="en">`.

## 3. Rules for the work

- **Every stage ends green on both suites**, read by exit code: `node test/core.test.js`, then `node test/build.js && node
  test/smoke.js`, plus `node test/help-guide.js` when a label or the guide changes. A check that tested Classic is deleted with
  Classic, not loosened; a check that tested something both styles do is moved to Modernist and kept.
- **A gallery before and after each stage.** Stage 0 makes `test/shots.js` draw every screen, both themes, at phone, tablet and
  desktop width. Stages 2 and 3 must not change a pixel (they only delete what is no longer drawn); every other stage's changes
  are looked at screen by screen.
- **Each new check is made to fail once** (`CLAUDE.md`, step 3).
- **Versions:** `core.js` changes in stage 2 (its palette), so `KITCHEN_CORE_VERSION` and both places in `index.html` move
  together. One `changelog.json` entry for the branch, dated from `date -u` on the day it is finished, `APP_VERSION` set to it;
  its changes start **Changed:**, **New:** or **Fixed:**.
- **Nothing about data changes.** No schema change, no change to how ingredients are named (`shoppingLine`, the dictionary) so no
  ticks are re-keyed, the export's format marker stays, `buildShoppingList` stays free of side effects. `formatDate` is used only
  for display (checked: none of its 23 calls build a key).
- **`help.html` and `docs/SPEC.md` change in the same commit as the behaviour they describe.** The household's tablet steps go in
  `docs/HOUSEHOLD-JOBS.md` (stage 9).

## 4. The stages

Each stage is one or more commits on the branch, pushed when green.

**Stage 0: tooling.** `test/shots.js` writes a gallery: Recipes, Planner, Shopping, History, the four Settings tabs, the viewer,
NEW RECIPE, + ENTRY and the filter sheet, light and dark, at 390, 1180 and 1440px, in Modernist. A second script compares two
galleries and lists the screens that differ. The gallery files stay out of the repo (`.gitignore`).

**Stage 1: Modernist on every device.** The start-up script always sets Modernist and forgets `kitchen.style`; STYLE leaves
Settings → APP, with `applyStyle`'s menu and toast. IBM Plex is no longer loaded. Archivo is served from the repository (the two
woff2 files of the house style, with its licence) instead of Google Fonts. `test/build.js` opens the test copy in Modernist; the
checks that assumed Classic are moved to Modernist or, where they tested Classic itself, deleted. `<html lang="en-GB">`.

**Stage 2: Classic's code goes.** Each `currentStyle()` branch keeps its Modernist side; `currentStyle`, `STYLE_LABELS`, the
`.classic-only` and `.brand-classic` markup, Classic's colour sets and `renderPieChart` are deleted; `.mod-only` stops hiding
anything. Classic's `PALETTE` in `core.js` gives way to the Modernist group colours. The report form's "Look" line keeps the theme.

**Stage 3: one stylesheet.** In small commits, each with an unchanged gallery: drop the `[data-style="modernist"]` scope; delete
Classic rules that Modernist overrides entirely; make the bridge's variables the tokens themselves; delete Classic's dark block.
The result is one stylesheet in the house style's token names (`--bg`, `--ink`, `--ink-72`, `--accent`, `--accent-fill`,
`--accent-deco`, `--space-1` to `--space-8` …). The `core.test.js` lints are rewritten for it: no radius but 0, no typeface but
Archivo, no `color-mix()`.

**Stage 4: the house rules in the stylesheet.** Type only on the scale (11, 13, 14, 15, 16, 18, 28, 32, 44, 56px; the recipe's
own title at 56px); weights 400, 600 and 800 only, 400 for running text and 600 for controls and names, so 800 is left for
titles, labels and big numbers; spacing only through `--space-*`. `core.test.js` gains a lint for each. Inputs on `bg` with a 1px
ink border; chips with a solid border; no left-bar marks (grouped dishes, the GROUPED bar); the brand square before the name; the
tap targets the review found short (VIEW LIST, What's new's issue links, THE WHOLE LIST, Library's checkbox, the notes box);
long instructions in `meta` (13px, sentence case) rather than spaced capitals; the × buttons in `ink-72`.

**Stage 5: red back to its three roles.** One red fill per screen (NEW RECIPE on Recipes, VIEW THE LIST on the Planner, START
COOKING on the viewer, the primary of a dialog). Ink, not red, for: CHOOSE A RECIPE and its +, the chosen COOK FOR number and
RESET, the last step of a recipe (marked by a rule and a label), card tags (`ink-72`), CANCEL, and boxes that are not in use.
Red stays for today, warnings, links, ranks and the focus ring.

**Stage 6: the screens as the mockups draw them.**
- Page titles are the menu's words: **Planner** (the date range beneath it), **Shopping**, **History** (the month as its heading).
- Planner: dishes cooked together in a ruled box headed COOKED TOGETHER with UNGROUP; the shopping block as a section card with
  VIEW THE LIST; an empty day on one line.
- Viewer: the title first, then the meta line; COOKING MODE, FAVOURITE, + SHORTLIST and **MORE** (EDIT, SHOPPING LIST FOR THIS,
  RESET TICKS, EXPORT PNG, PRINT / A4 PDF, DELETE…), with COOK FOR on the same row; the menu is a real menu (arrow keys, Esc,
  focus back to MORE).
- Menu: SHORTLIST goes, its count moves to PLANNER.
- Phone: the app's name and square above a bar of five that fits; no empty band; the shortlist first on the Planner; a week with
  nothing planned folds to one row (SHOW 7 EMPTY DAYS); a shopping bar at the foot; the recipe grid's scroll arrow clear of its
  text and the overview's labels not cut.
- + ENTRY: CANCEL plain, the meal buttons in capitals, the date written as 22 Sep 2026.

**Stage 7: behaviour.**
- **One way to open an overlay:** focus moves in, Esc, × and the backdrop close it, focus returns to what opened it, and the page
  behind is `inert`. Every dialog and sheet uses it.
- **Undo, not "Are you sure?".** Of the 19 `confirm()` calls, those that can be undone happen at once with UNDO in a toast for
  ten seconds (ungroup, untick all, remove from a past day, take out of the stats, forget a match, stop sharing). Those that
  cannot (delete a recipe, merge sources or keywords, import over the library, a week start that clears ticks, disconnect the
  calendar, delete a keyword or a swap) ask in the house dialog instead of the browser's box. The 6 `alert()` calls become toasts.
- **Dates** come from one function written for the UK: 19 Sep, 9 Dec 2026, Tue 22 Sep. Never the browser's own format.
- **Appearance per device** (§1.4). The setting's words say "This device only".
- READ REPLY is not greyed out before COPY PROMPT; pressing it early says what to do.

**Stage 8: the other pages.** `help.html`, `privacy.html` and `terms.html` in the house style, with Archivo from the repository.
The guide loses its words about Classic and gains the new screens (MORE, the menu, the phone Planner, Undo).

**Stage 9: the record.** `docs/SPEC.md` (§5 throughout, §5.9 Settings), `docs/ARCHITECTURE.md` (one style; the unused
`dark_mode` column in §4), `docs/STATUS.md` §1, `test/README.md`, the changelog entry, and a new job in `docs/HOUSEHOLD-JOBS.md`
for the tablet (the menu, the Planner, the viewer's MORE, Undo, a phone, and dark mode on one device only). Job 11's Classic step
comes off. Then the PR. This plan is deleted when the household reports the job passed.

## 5. Risks

- **Stage 3 is where a screen could quietly change.** It is split into small commits, each held to an unchanged gallery; a commit
  that changes a pixel is not a deletion and is undone.
- **The smoke suite takes many minutes a run**, and stages 1 and 2 rewrite many of its checks. Each stage runs it in full before the
  next starts.
- **The test copy is not the tablet.** The suites stub Supabase and run Chromium on Linux; the household's job is the check that
  counts.
- **Appearance per device** means a device follows the system until it is set; the household's current choice is used as each
  device's starting value the first time it opens the new version, so nothing changes on the day.
