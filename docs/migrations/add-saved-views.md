# Migration: saved views of the household's own (`household_settings.saved_views`)

15 Dec 2026. The **SAVED VIEWS** in the menu were four views fixed in the code. Now the household makes, renames and deletes them
from the FILTERS sheet, and the list is kept here, one list per household, so every device shows the same views.

*(A markdown page rather than a `.sql` file because `.gitignore` excludes `*.sql`, on purpose: nothing that looks like a data dump
may be committed to this public repo. It carries DDL only and no data.)*

**Applied** by the household (date not recorded). Read back on 1 Jan 2027: the column and its check are there.

## Who and when

**The household applies this from the Supabase dashboard's SQL editor.** A session does not apply it (`CLAUDE.md`: a schema change
is the household's to apply). Paste the statement below and run it once. Running it again changes nothing.

**Apply it before merging.** That is the usual order. The other order is also safe, and this is why: the app reads the
settings row with `select('*')` and sends `saved_views` only when that row carries the column (`savedViewsAvailable` in
`index.html`). Merged first, the menu shows the four starting views and the sheet offers no SAVE VIEW. Until the column exists,
the app behaves as it did before, apart from the new TIME, NOT COOKED IN and FAVOURITES ONLY filters, which are stored nowhere.

## The statement

Drafted on 15 Dec 2026 from `docs/ARCHITECTURE.md` §4 and `add-converter-ack.md`, not from the live schema: the session's
Supabase connection did not reach the app's project. `household_settings` is documented as having `household_id`, `week_start_day`,
`dark_mode`, `updated_at`, `calendar_remind_at`, `calendar_auto`, `calendar_auto_remind` and `converter_ack_version`, and nothing
called `saved_views`. The first check below reads the live schema.

```sql
begin;

-- The household's saved views, as a JSON list. Null until the list is first changed: the app then shows its four starting views.
alter table public.household_settings
  add column if not exists saved_views jsonb;

-- A list, or nothing: never an object or a bare value, which the app would read as no list.
alter table public.household_settings
  drop constraint if exists household_settings_saved_views_is_array;
alter table public.household_settings
  add constraint household_settings_saved_views_is_array
  check (saved_views is null or jsonb_typeof(saved_views) = 'array');

commit;
```

## Why each part is there

- **On `household_settings`, not a table of its own.** The list is short, changed by hand, and always read and written whole, as
  the menu shows it. A column on the one settings row needs no new table, policy or grant. The cost: two devices changing the list
  at the same moment keep the later one's list. The app reloads the list whenever the tab comes back into view.
- **Null to begin with.** Null means "never changed", so each household starts with the four views the menu always had
  (`DEFAULT_SAVED_VIEWS`), now built from ordinary filters. Its first change writes the whole list, those four included.
  An empty list means a household that has deleted every view.
- **The check.** It keeps the column a list, so nothing else written there can be misread as one.
- **No policy or grant.** The column takes the table's row-level security and grants: `authenticated` only, as for every other
  settings column.

## What a view holds

Each element is `{ id, name, course, keywords, words, source, sort, maxMinutes, notCookedDays, favourites }`. `cleanSavedView`
in `index.html` reads it, and drops anything else.

## Tried first

On a scratch Postgres 16 in the session (15 Dec 2026), with a `household_settings` table of the documented shape, two rows and
`authenticated` granted on the table:

- It added one nullable `jsonb` column, and both rows read null.
- A second run gave notices and no error.
- An object (`{"a":1}`) was refused by the check. A list was accepted.
- `authenticated` had select, insert and update on the new column through the table's grant.
- The undo below removed the column and the constraint.

## After it is applied

```sql
select column_name, data_type, is_nullable from information_schema.columns
 where table_schema = 'public' and table_name = 'household_settings' and column_name = 'saved_views';
-- expect one row: saved_views | jsonb | YES
select count(*) as households, count(saved_views) as changed from public.household_settings;
-- expect: the number of households | 0 (until a household first saves, renames or deletes a view)
```

Then add it to the migration history in `docs/INFRASTRUCTURE.md`, and change "Waiting" above to "Applied" with the date.

## To undo

Without the column, the menu goes back to the four starting views and SAVE VIEW goes from the sheet. Nothing needs putting back
first.

```sql
begin;
alter table public.household_settings drop constraint if exists household_settings_saved_views_is_array;
alter table public.household_settings drop column if exists saved_views;
commit;
```

This loses every household's own views.
