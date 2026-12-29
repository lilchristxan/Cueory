-- Each day's real puzzle and theme for the daily games (D-61, D-75).
--
-- wordpill, the crossword, piccline and hello cards play labelled samples from the public repository until this table
-- holds a real puzzle for the day. A puzzle's answer is an answer key, so the table is closed to every website role,
-- like `flags` (D-88). The only way in is daily_puzzle(game, day), and it answers only for a date that is today
-- somewhere.
--
-- The time-zone rule, in plain words: a day's puzzle opens when that date begins in the first place on Earth
-- (Kiritimati in Kiribati, 14 hours ahead of UTC) and closes when the date has ended in the last (12 hours behind UTC).
-- Everyone has the puzzle for the whole of their own day, and a date that has not begun anywhere is never given out.
-- This server's clock decides: no date, device clock or time zone a visitor sends can move it. What it does allow: from
-- 3 in the morning in Arizona, someone who asks for tomorrow's date gets it, because in Kiribati it is already
-- tomorrow. Nobody gets the day after.
--
-- Limits. Signed-out visitors may call it, because the games need no account. A count per person, as in submit_flag,
-- isn't possible: there is no account to count, and Supabase's way of limiting by visitor stores IP addresses and works
-- only for writes (https://supabase.com/docs/guides/api/securing-your-api), which the privacy rule (CLAUDE.md rule 2)
-- and this read-only function rule out. Instead: it is one lookup by primary key, a puzzle is at most 16 KB, only two or
-- three dates can be answered at any moment so asking again gives nothing new, and the browser is told to keep an answer
-- for an hour (response.headers, https://docs.postgrest.org/en/v12/references/transactions.html).
--
-- To undo (the games go back to their samples by themselves; the puzzles stay safe in Christian's private folder):
--   drop function public.daily_puzzle(text, date);
--   drop table public.daily_puzzles;
--
-- NOT applied by the agent that wrote it: Christian approves anything touching the database. Staging first.

create table public.daily_puzzles (
  -- The date the puzzle is for, on the visitor's own calendar.
  day date not null,
  -- The games' inside names (docs/CONTENT-HANDOFF.md): pulse is wordpill, cueword the crossword and suture piccline.
  -- 'theme' is the day's theme, which every game shares.
  game text not null
    constraint daily_puzzles_game check (game in ('theme', 'pulse', 'cueword', 'suture', 'hello-cards')),
  -- Only the crossword has levels, one puzzle each.
  level text not null default ''
    constraint daily_puzzles_level
      check (case when game = 'cueword' then level in ('easy', 'mid', 'hard') else level = '' end),
  puzzle jsonb not null
    constraint daily_puzzles_puzzle check (jsonb_typeof(puzzle) = 'object' and octet_length(puzzle::text) <= 16384),
  primary key (day, game, level)
);

comment on table public.daily_puzzles is
  'Each day''s real puzzles and theme (D-61). Answer keys: no website role has access; only daily_puzzle() gives them out.';

-- Nothing for anon or authenticated. The service role is the loader Christian runs by hand (scripts/content/load.mjs).
grant select, insert, update, delete on table public.daily_puzzles to service_role;

alter table public.daily_puzzles enable row level security;

-- Written down as well as granted away, so the rule survives a later grant by mistake (as for flags, D-88).
create policy "no website role reads or writes daily puzzles"
  on public.daily_puzzles
  as restrictive
  for all
  to anon, authenticated
  using (false)
  with check (false);

-- ---------------------------------------------------------------- daily_puzzle

-- grant-exception: public.daily_puzzle: signed-out visitors play the daily games, and it gives out only today's puzzle
--
-- One game's puzzle for one date, with the day's theme, as the list src/islands/puzzlefeed.ts checks:
-- [{ "game", "date", "puzzle" }, ...]. The crossword has one entry per level. Ask for 'theme' to get the theme alone.
-- A date that isn't open, an unknown game and a day with nothing loaded all look the same: an empty list or no puzzle.
create function public.daily_puzzle(game text, day date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  answer jsonb;
begin
  select coalesce(
           jsonb_agg(jsonb_build_object('game', p.game, 'date', p.day, 'puzzle', p.puzzle) order by p.game, p.level),
           '[]'::jsonb)
    into answer
    from public.daily_puzzles p
    where p.day = daily_puzzle.day
      and p.game in (daily_puzzle.game, 'theme')
      -- Today somewhere: from the date it is now in the last time zone to the date it is now in the first.
      and p.day between (now() at time zone 'Etc/GMT+12')::date and (now() at time zone 'Pacific/Kiritimati')::date;

  -- An empty answer is never kept, so a puzzle loaded later today shows on the next visit.
  if answer <> '[]'::jsonb then
    perform set_config('response.headers', '[{"Cache-Control": "public, max-age=3600"}]', true);
  end if;
  return answer;
end;
$$;

comment on function public.daily_puzzle(text, date) is
  'One daily game''s puzzle and the day''s theme, only for a date that is today somewhere (D-61). Visitors may call it.';

revoke execute on function public.daily_puzzle(text, date) from public, anon, authenticated;
grant execute on function public.daily_puzzle(text, date) to anon, authenticated;
