# Status: where things stand, and how to start a session

The one page to read first after `README.md` and `CLAUDE.md`. It says what is built, what is open, and what not to undo. For
*what the app does* read `docs/SPEC.md`; for *how it is built*, `docs/ARCHITECTURE.md`; for repos, Supabase and secrets,
`docs/INFRASTRUCTURE.md`; for what only the household can do, `docs/HOUSEHOLD-JOBS.md`.

**Brought up to date 1 Nov 2026.** Checked that day against `main` at `19bd473`, GitHub (open pull requests and issues) and the live database (read-only: column
metadata, counts and the Edge Function versions; no household rows). It carries no test counts: run the suites, and CI is the record.

---

## 1. Where things stand (1 Nov 2026)

- **The app is live and in daily use.** `main` is production: GitHub Pages serves it and every merge deploys. App version
  `2026-11-01.2` (`APP_VERSION`, `index.html`), core `2026-11-01.2` (`KITCHEN_CORE_VERSION`, `core.js`): read from `main`, not from the running app.
- **Open work on GitHub** (read 1 Jan 2027): #261 (one ingredient split into two or more flows: planned, `docs/PLAN-SPLIT.md`) and #252 (the search left behind after choosing a recipe for a day: fixed in app
  version 2027-01-01.1). On 1 Jan 2027 #199, #200, #223, #240, #241, #246 and #249 were closed as completed and #234 as not planned. Closing them did not check anything on the tablet:
  the jobs still on `docs/HOUSEHOLD-JOBS.md` are still to do.
- **Tablet checks:** the household reported every job on `docs/HOUSEHOLD-JOBS.md` complete on 1 Nov (sign-in, REPORT A BUG OR AN IDEA, COOK AHEAD, READ BY CHAT); that is a report,
  and what a session saw is recorded under "Recently done" there. Not yet reported on a device: the Modernist default, the Recipes grid and hiding the menu on every screen
  (#199, #200).
- **One look, and the design review's fixes** (10 to 11 Dec 2026, `docs/PLAN-MODERNIST-ONLY.md`, app version 2026-12-11.1): Classic is gone, and the
  screens, Undo, the house dialog, UK dates and per-device APPEARANCE are built on branch `claude/modest-knuth-5s3sc9`; awaiting the pull request and Job 19.
  The plan is deleted when Job 19 is reported passed.
- **Schema:** `add-adhoc-calendar.md` (an ad-hoc entry's calendar bell) was applied by the household and read back on 21 Dec 2026, with `calendar-sync` v9 deployed the same day; Job 24 waits on the merge. `add-saved-views.md` (15 Dec 2026, the menu's saved views made by the household) is applied: the column and its check were read back on 1 Jan 2027; Job 21. Before it, `add-shopping-extras.md` and `add-shopping-extra-aisles.md` (#241) were applied by the household and read back on 15 Nov 2026 (`docs/INFRASTRUCTURE.md` §3). `add-cook-ahead.md` is applied: both columns and the constraint were read back on 1 Nov (`docs/INFRASTRUCTURE.md` §3).
- **Edge Functions:** five; `calendar-sync` deployed as v9 on 21 Dec 2026 for `add-adhoc-calendar.md` and read back; nothing waiting. The dashboard's list gave the versions the card records on 1 Nov; the deployed source was not read back.
- **Households:** four (the family's, the relatives', Test Kitchen, and the live check's); `households` held four rows on 1 Nov. Testing is done in Test Kitchen.
- **Backups:** nightly database dump, weekly photo mirror, weekly live check, in `PrivateBackup`; a weekly Drive copy of the export. Not checked on 1 Nov.
- **Documentation** was rationalised on 22 Oct: the plans, reviews and handovers are gone, and `SPEC.md` and this page replace them. Anything removed is at commit
  `67b552e` of `main`: `git show 67b552e:docs/<file>`. A reference in a code comment to a removed document, or a finding number
  (`F5`, `F45`; two review series overlap), is read there.

## 2. The Build Brief, against what was built

`docs/BUILD-BRIEF.md` defines the reference codes used in code comments. **All of them are built.**

| Area | Codes | Where it lives now |
| --- | --- | --- |
| Settings | S1 week start, S2 dark mode, S3 word matches | `SPEC.md` §5.9 |
| Planner | P1 servings per dish, P2 total time on cards, P3 calendar push (with reminders per meal) | §5.5, §6.6 |
| Recipe viewing | R1 reset ticks, R2 collapsing sidebar, R3 Group Viewer, R4 dated cooking notes, R5 scale by servings, R6 servings mandatory, R7 images | §5.2, §5.4, §6.4 |
| Shopping list | SL1 units, SL2 name matching, SL3 hide ticked, SL4 reset ticks, SL5 week selection | §5.7, §6.2 |
| History | H1 meal type, H2 ad-hoc entries, H3 CSV | §5.8 |
| Converter | C1 equipment, C2 source URL, C3 timed MERGEs, C4 servings, C5 phrasing, C6 units, C7 test set | `converter/conversion-instructions.md`, `converter/test-set.md` |
| Architecture | Pages hosting, Supabase, household id on every table, private backup repo, images in Storage, calendar reminders | `INFRASTRUCTURE.md` |

Added since the brief, all in `SPEC.md`: recipe sharing between households, the Drive backup, PRE-MADE and COOKED ✓, SERVE WITH /
OFTEN WITH, FINISH TOGETHER, preparation as steps, AUDIT on the shopping list, the source-photo store, several recipes at once through NEW RECIPE, LIBRARY CHECK,
the Modernist style, + OTHER on the Planner, the converter reminder, the version bar, COOK AHEAD, REPORT A BUG OR AN IDEA, IN OTHER NOW (Shopping Aisles), CHECK ALL AGAINST SOURCES and
READ BY CHAT.

## 3. What is open

1. **The run sheet is built and closed.** The run sheet (hands-off steps in the recipe format, a live timeline with EAT AT, your hands, ovens, START COOKING and
   timers) was planned in `docs/PLAN-RUN-SHEET.md` and built on 23 and 24 Oct 2026 (#189 to #195, then #205 for the timers), with a pass over the family household's recipe
   text on 24 Oct (95 `, hands off` marks in 50 of its 76 recipes; the record is in the private backup repo, and the one later correction of an onion step on 25 Oct is
   there too). The converter's rule for the mark was settled in #202 and #210. What the app now does is in `docs/SPEC.md` §5.2. You reported the tablet checks passed on 25 Oct 2026;
   that is a report, not something a session saw, except that the family household's confirmed converter version read `2026-10-25.1` in the database that day. The plan
   was closed and deleted on 25 Oct: it is at commit `9851f20` (`git show 9851f20:docs/PLAN-RUN-SHEET.md`), which is what the code comments citing its sections mean.
   The timers rehearsal lives on as a standing check, `docs/TEST-PLAN.md` section H.
2. **Open issues** (read 1 Jan 2027). **#261**: splitting one ingredient into two or more flows (separated eggs, an orange's zest and juice) and mixtures. Planned
   in `docs/PLAN-SPLIT.md`, which has the order of work; reading the line, laying out the rows and the screen are built (app version 2027-01-01.2); the household reported the tablet check done that day, and the
   converter writes it (converter version 2027-01-01.1). The household's own recipes that needed it were rewritten the same day. The converter tests passed that day too. Next: the other
   households' recipes, which are theirs to agree.
   **#252** is fixed in app version 2027-01-01.1. Built and closed, with tablet checks still on the job list: the Planner's previous days (#223, Job 7), the Planner on a slow start
   (#240, Job 13), shopping extras (#241, Jobs 14 to 16; `docs/PLAN-SHOPPING-EXTRAS.md` stays until they are reported) and logging a missed meal (#249, Job 18). Renaming the
   repository (left over from #199) is not started and waits on the household's answers. Plans of closed work are in history: `git show 40e461d:docs/PLAN-COOK-AHEAD-AND-REPORTS.md`
   (#198, #221) and `git show 67b552e:docs/PLAN-PREVIEW-SITE.md` (#100).
3. **Household jobs** are in `docs/HOUSEHOLD-JOBS.md`, which says which are waiting.
4. **Checking many recipes against their sources at once** (`docs/PLAN-BULK-VALIDATE.md`) is built: IN OTHER NOW (#225), CHECK ALL (#227), READ BY CHAT (#228) and the comparison fix with
   OPEN carrying the list (#229). The household worked the library through it and reported it complete on 1 Nov. Two things in the plan are not built, and the plan stays until
   they are built or moved to issues: reading a page's servings for a recipe that has none (it needs an Edge Function change the household deploys, and a write to the recipe's
   `SERVINGS:` line, which follows `CLAUDE.md`'s recipe-text procedure; count the recipes without servings first) and a LIBRARY CHECK filter for recipes read by a chat. Not checked
   on a real list: whether a curly against a straight apostrophe shows as a difference.
   **INSPIRE ME** (suggestions on the Planner by protein, how lately cooked and effort) is built and its plan closed (11 Nov 2026; `docs/SPEC.md` §5.5; the plan is at
   `a9d94b7`, `git show a9d94b7:docs/PLAN-INSPIRE-ME.md`, which is what code comments citing it mean). The household reported all of it, A WEEK included, good in the app
   (11 and 12 Nov). From that use came one change, built 12 Nov (app version 2026-11-12.1): a suggestion goes onto the shortlist, not onto a day, and the one INSPIRE ME
   button is in the shortlist's column. Its plan is at `c72d2cf` (`git show c72d2cf:docs/PLAN-INSPIRE-ME-SHORTLIST.md`); where the build differs from it, the household
   chose so on seeing it: the panel opens above the days, not in the narrow column, so A WEEK's buttons stayed in the panel. The household reported it good (12 Nov). A third week
   choice, FUTURE WEEK (a fresh week for the shortlist that does not look at the Planner; app version 2026-11-12.3, `docs/SPEC.md` §5.5), awaits the tablet check, Job 12. A lean
   towards dishes that share fresh ingredients was measured and left out: issue #234 (closed as not planned).
5. **Optional, not planned:** a "download all source files" backup; drawing a PDF's pages inside the app;
   and four ideas parked from the run sheet's review, each wanting its own issue if picked up: **Trace** (hold a box to dim everything that does not feed it), folding away
   finished rows and columns in cooking mode, a step-through view (one "now" card at a time), and drawn connector lines between boxes.
6. **Housekeeping a session can do:** re-measure the live library every ten or so new recipes ("Re-measuring the live library",
   `test/README.md`) and look at what the shopping list puts in Other; new dictionary rows are edited in `core.js`, then
   `node tools/generate-ingredient-names.js`.

## 4. Two things not to undo

- **`PrivateBackup`'s default branch** is `claude/recipe-app-supabase-0z139o`, not `main`. The schedules fire from it.
- **The dump's two fixes:** the Session pooler connection string, and `pg_dump` 17 by its full path.

## 5. Starting a session

Change the task line and nothing else.

```
I'm continuing work on my Kitchen recipe app, in the repo crispy-lettuce/RecipeFlowKeeper.
main is production: GitHub Pages serves it and every merge deploys to the tablet I cook
from. Work on a branch and open a pull request when the work is tested. Never merge.

YOUR JOB THIS SESSION: <one thing>, and nothing else.

Read first, in this order: CLAUDE.md (its first three sections apply to the letter),
docs/STATUS.md, docs/SPEC.md, docs/ARCHITECTURE.md, and the code the job touches.

Then, before any change, write five lines in chat: what changes, which files, what it must
not touch, the numbers you expect before and after, and the checks you will add. Wait for
my "go".

Do not: reopen a decision I have made; change the schema (the SQL goes in docs/migrations/
for me to apply first); add a dependency or deploy an Edge Function; block a save or delete
anything without a tap; write recipe text to the database except by CLAUDE.md's rules;
commit recipe, plan or diary data or real ingredient lines; merge; claim a test passed
without reading its exit code.

Must: run node test/core.test.js and node test/build.js && node test/smoke.js before and
after (set PLAYWRIGHT_CHROMIUM to the chrome under /opt/pw-browsers/chromium-*/chrome-linux/
if no browser is found; the smoke suite is slow); break every new check once and see it fail
by name; bump core.js's version in all three places if core.js changes; update changelog.json,
help.html and docs/SPEC.md for anything the household will notice; read git diff origin/main
for private data; take dates from date -u; say in the PR what was verified and what was not.

When unsure, stop and ask. A smaller PR is always fine.
```

### Other starting points

- **Adding recipes:** through the app's NEW RECIPE form: one at a time, or a batch pasted or chosen as a file, which goes to a review (`docs/SPEC.md` §5.3). A batch
  written straight to the database is the exception, and follows `CLAUDE.md`'s rules for recipe text.
- **A regression pass:** `docs/TEST-PLAN.md`, after a change to `hydrate()`, the write queue, or anything its expected counts
  depend on. Re-read those counts from the database first.
- **After a restore from backup, or a save made offline:** Settings → Library → RECIPE PHOTOS → RE-HOST EXTERNAL IMAGES
  (`docs/IMAGES.md`).
