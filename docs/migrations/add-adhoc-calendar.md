# Migration: an ad-hoc entry in the calendar (`recipe_logs.calendar_remind`)

20 Dec 2026. An ad-hoc entry on the Planner (a meal with no recipe, added with + ADD → OTHER or History's + ENTRY) gets a
bell of its own, like a dish's. It starts **off**, which means the entry is not in Google Calendar, exactly as now. Tapped
**on**, the entry goes into the day's calendar event with the reminder the evening before. Taking the day out of the
calendar (IN CALENDAR off) turns its ad-hoc bells off too. This column records the bell.

*(A markdown page rather than a `.sql` file because `.gitignore` excludes `*.sql`, on purpose: nothing that looks like a data dump
may be committed to this public repo. It carries DDL only and no data.)*

**Applied** by the household from the dashboard's SQL editor, reported on 21 Dec 2026 (time not recorded). A session read the
column back at 07:27 UTC that day (check 1: `calendar_remind`, `boolean`, `NO`, `false`), then deployed `calendar-sync` v9 at the household's
request and read its source back. What remains is the merge.

## Who and when

**The household applies this from the Supabase dashboard's SQL editor.** A session does not apply it (`CLAUDE.md`: a schema change
is the household's to apply). Paste the statement below and run it once. Running it again changes nothing. The same pull request
changes `supabase/functions/calendar-sync/index.ts`, which the household also redeploys from the dashboard, pasting the file from
its raw GitHub URL.

**The usual order: apply this, redeploy `calendar-sync`, then merge.** Any other order is also safe, which is why:

- **Merged before the column exists:** the app asks the database whether the column is there (`select('calendar_remind').limit(1)`,
  read apart from the rest of the load, as for COOK AHEAD), and until it is, an ad-hoc entry has no bell and no save names the column
  (`adHocRemindAvailable` in `index.html`). The Planner is exactly as it is now.
- **`calendar-sync` redeployed before the column exists:** it reads the diary with `select('*')`, which never names the column, and
  a row without it counts as off. The calendar is exactly as it is now.
- **The column applied and the app merged, the function not yet redeployed:** a bell can be turned on, and the old function ignores
  it, so the entry is not in the calendar until the redeploy; then SYNC NOW (Settings → APP → CALENDAR) brings every day into step.

## The statement

Drafted on 20 Dec 2026 from the app's code, not from the live schema. `addDiaryEntry` in `index.html` writes `id`, `household_id`,
`recipe_id`, `title`, `cooked_on`, `meal_type`, `note`, and `premade` and `cook_ahead` when they are set. The first check below reads
the live schema.

```sql
alter table public.recipe_logs
  add column if not exists calendar_remind boolean not null default false;
```

## Why it is this

- **A column on the diary row, not a list on the Planner's day.** An ad-hoc entry is a `recipe_logs` row, not part of
  `planner_days`, and a day with only ad-hoc entries often has no `planner_days` row at all. On the row, the bell goes with the
  entry: removed, moved to another day or brought back with UNDO, it stays with it, and nothing can be left pointing at a deleted entry.
- **Not null, default false.** Every entry there now stays out of the calendar, as it is today, until someone taps its bell.
- **One state, not three.** A dish has three (not in the calendar, in it, in it with the reminder). The household asked for the
  simplest on 20 Dec 2026: an ad-hoc entry is either out, or in with the reminder.
- **Only an ad-hoc entry uses it.** A cooked recipe's row keeps it false; the app never sets it on one, and `calendar-sync` reads it
  only on rows with no `recipe_id`.
- **No policy or grant.** The column takes the table's row-level security and grants, as every other `recipe_logs` column does.

## Checks

1. The column, as the app will read it:

   ```sql
   select column_name, data_type, is_nullable, column_default
   from information_schema.columns
   where table_schema = 'public' and table_name = 'recipe_logs' and column_name = 'calendar_remind';
   ```

   **You should see:** one row: `calendar_remind`, `boolean`, `NO`, `false`.

2. Nothing switched on yet:

   ```sql
   select count(*) filter (where calendar_remind) as on_, count(*) as entries
   from public.recipe_logs;
   ```

   **You should see:** `on_` 0, and `entries` the number of diary rows.

## Undo

```sql
alter table public.recipe_logs drop column if exists calendar_remind;
```

The app then reads the column as missing again: ad-hoc entries have no bell, and the next sync of a day (or SYNC NOW) takes them
out of the calendar. Nothing else is lost.
