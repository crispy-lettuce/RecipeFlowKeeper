# Migration: swaps used always (`ingredient_swaps.always_use`)

19 Dec 2026. A swap in Settings → INGREDIENTS → SWAPS can now be ticked **ALWAYS USE**. Every recipe being cooked, and the
shopping list, then shows the replacement in the original's place, for the whole household (asked for an allergy). The
recipes themselves are not changed: the app swaps the words on their way to the screen and the list, and unticking puts them
back. This column records the tick.

*(A markdown page rather than a `.sql` file because `.gitignore` excludes `*.sql`, on purpose: nothing that looks like a data dump
may be committed to this public repo. It carries DDL only and no data.)*

**Applied** by the household from the dashboard's SQL editor on 19 Dec 2026, reported at 20:36 UTC. The checks below were not read back by a session: its Supabase connector reaches a different project.

## Who and when

**The household applies this from the Supabase dashboard's SQL editor.** A session does not apply it (`CLAUDE.md`: a schema change
is the household's to apply). Paste the statement below and run it once. Running it again changes nothing.

**Apply it before merging.** That is the usual order, and the one to follow. The other order would also be safe: the app asks the
database whether the column exists (`select('always_use').limit(1)`, read apart from the rest of the load, as for PRE-MADE), and
until it does, Settings shows no ALWAYS USE tick, no swap is used always, and no save names the column (`swapsAlwaysAvailable` and
`swapToRow` in `index.html`). Merged first, swaps would work exactly as they do now.

## The statement

Drafted on 19 Dec 2026 from the app's code, not from the live schema: the session's Supabase connection did not reach the app's
project. `swapToRow` in `index.html` writes `id`, `household_id`, `original`, `replacement`, `ratio` and `notes`, and
`docs/ARCHITECTURE.md` §4 lists nothing more on `ingredient_swaps`. The first check below reads the live schema.

```sql
alter table public.ingredient_swaps
  add column if not exists always_use boolean not null default false;
```

## Why it is this

- **A column on the swap, not a list of its own.** The tick belongs to one swap and is changed with it; the app already saves a
  swap as one row (`saveSwap`), so the tick goes with that same write.
- **Not null, default false.** Every swap there now stays a suggestion, as it is today, until someone ticks it.
- **No policy or grant.** The column takes the table's row-level security and grants: `authenticated` only, as for every other
  swap column.

## Checks

1. The column, as the app will read it:

   ```sql
   select column_name, data_type, is_nullable, column_default
   from information_schema.columns
   where table_schema = 'public' and table_name = 'ingredient_swaps'
   order by ordinal_position;
   ```

   **You should see:** the six columns above, and `always_use`, `boolean`, `NO`, `false`.

2. Nothing ticked yet:

   ```sql
   select count(*) filter (where always_use) as ticked, count(*) as swaps
   from public.ingredient_swaps;
   ```

   **You should see:** `ticked` 0, and `swaps` the number of swaps the household has.

## Undo

```sql
alter table public.ingredient_swaps drop column if exists always_use;
```

The app then reads the column as missing again: every swap is a suggestion, and nothing else is lost.
