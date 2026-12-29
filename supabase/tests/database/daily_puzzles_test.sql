-- The daily games' real puzzles (D-61): the table is closed to every website role, and daily_puzzle() gives a visitor one
-- game's puzzle only for a date that is today somewhere on Earth. Run by `supabase test db` on a throwaway local
-- database; the made-up rows below exist only inside this test.
begin;
create extension if not exists pgtap with schema extensions;
select plan(38);

-- The rule worked out a second way (hours from UTC, not the named time zones the function uses): the earliest and the
-- latest date it is anywhere right now. now() stands still inside this test, for the function too.
create temporary table clock as
  select ((now() at time zone 'UTC') - interval '12 hours')::date as first_open,
         ((now() at time zone 'UTC') + interval '14 hours')::date as last_open;
grant select on clock to anon, authenticated;

-- A word and a theme for every date from three days before the first open date to three days after the last.
insert into public.daily_puzzles (day, game, puzzle)
  select d::date, 'pulse', jsonb_build_object('word', 'abcde', 'cue', 'sample ' || d::date)
  from clock, generate_series(first_open - 3, last_open + 3, interval '1 day') d;
insert into public.daily_puzzles (day, game, puzzle)
  select d::date, 'theme', jsonb_build_object('theme', 'sample theme ' || d::date)
  from clock, generate_series(first_open - 3, last_open + 3, interval '1 day') d;
insert into public.daily_puzzles (day, game, level, puzzle)
  select first_open, 'cueword', level, jsonb_build_object('level', level)
  from clock, unnest(array['mid', 'easy', 'hard']) level;

-- ---- Who may do what.
select table_privs_are('public', 'daily_puzzles', 'anon', array[]::text[], 'visitors have no access to the puzzles');
select table_privs_are('public', 'daily_puzzles', 'authenticated', array[]::text[], 'students have no access to the puzzles');
select table_privs_are('public', 'daily_puzzles', 'service_role', array['SELECT', 'INSERT', 'UPDATE', 'DELETE'], 'the loader can read and write the puzzles');
select ok(
  (select relrowsecurity from pg_class where oid = 'public.daily_puzzles'::regclass),
  'row-level security is on'
);
select ok(
  exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'daily_puzzles'
      and permissive = 'RESTRICTIVE' and cmd = 'ALL'
      and roles @> array['anon', 'authenticated']::name[] and cardinality(roles) = 2
      and qual = 'false' and with_check = 'false'
  ),
  'the puzzles have an explicit policy that refuses every website role'
);
select ok(
  has_function_privilege('anon', 'public.daily_puzzle(text, date)', 'execute')
    and has_function_privilege('authenticated', 'public.daily_puzzle(text, date)', 'execute')
    and not has_function_privilege('service_role', 'public.daily_puzzle(text, date)', 'execute'),
  'visitors and students can run daily_puzzle, by name and not through PUBLIC'
);
select ok(
  (select prosecdef and provolatile = 's' and proconfig @> array['search_path=""']
   from pg_proc where oid = 'public.daily_puzzle(text, date)'::regprocedure),
  'daily_puzzle is security definer with an empty search_path, and only reads'
);

-- ---- What the table refuses.
select throws_ok(
  $$ insert into public.daily_puzzles (day, game, puzzle) values ('2026-12-29', 'sudoku', '{}') $$,
  '23514', null, 'a game the site has no puzzle for is refused'
);
select throws_ok(
  $$ insert into public.daily_puzzles (day, game, puzzle) values ('2026-12-29', 'cueword', '{}') $$,
  '23514', null, 'a crossword without a level is refused'
);
select throws_ok(
  $$ insert into public.daily_puzzles (day, game, level, puzzle) values ('2026-12-29', 'pulse', 'easy', '{}') $$,
  '23514', null, 'a level on any other game is refused'
);
select throws_ok(
  $$ insert into public.daily_puzzles (day, game, puzzle) values ('2026-12-29', 'suture', '["not an object"]') $$,
  '23514', null, 'a puzzle that is not an object is refused'
);
select throws_ok(
  $$ insert into public.daily_puzzles (day, game, puzzle)
     values ('2026-12-29', 'suture', jsonb_build_object('grid', repeat('a', 16384))) $$,
  '23514', null, 'a puzzle over 16 KB is refused'
);
select throws_ok(
  $$ insert into public.daily_puzzles (day, game, puzzle) select first_open, 'pulse', '{}' from clock $$,
  '23505', null, 'a game has one puzzle a day'
);

-- ---- Signed out.
set local role anon;
set local "request.jwt.claims" to '{"role": "anon"}';
set local "request.jwt.claim.sub" to '';

select throws_ok($$ select puzzle from public.daily_puzzles $$, '42501', null, 'a visitor cannot read the table');
select throws_ok(
  $$ insert into public.daily_puzzles (day, game, puzzle) values ('2026-12-29', 'pulse', '{}') $$,
  '42501', null, 'a visitor cannot add a puzzle'
);
select throws_ok($$ update public.daily_puzzles set puzzle = '{}' $$, '42501', null, 'a visitor cannot change a puzzle');
select throws_ok($$ delete from public.daily_puzzles $$, '42501', null, 'a visitor cannot delete a puzzle');

select results_eq(
  $$ select public.daily_puzzle('pulse', first_open) from clock $$,
  $$ select jsonb_build_array(
       jsonb_build_object('game', 'pulse', 'date', to_char(first_open, 'YYYY-MM-DD'),
                          'puzzle', jsonb_build_object('word', 'abcde', 'cue', 'sample ' || first_open)),
       jsonb_build_object('game', 'theme', 'date', to_char(first_open, 'YYYY-MM-DD'),
                          'puzzle', jsonb_build_object('theme', 'sample theme ' || first_open)))
     from clock $$,
  'a visitor gets the day''s puzzle and its theme'
);
select results_eq(
  $$ select d::date from clock, generate_series(first_open - 3, last_open + 3, interval '1 day') d
     where jsonb_array_length(public.daily_puzzle('pulse', d::date)) > 0 order by 1 $$,
  $$ select d::date from clock, generate_series(first_open, last_open, interval '1 day') d order by 1 $$,
  'every date that is today somewhere is open, and no other date is'
);
select is(
  (select public.daily_puzzle('pulse', last_open + 1) from clock), '[]'::jsonb,
  'the first date that has not begun anywhere is refused, though its puzzle is loaded'
);
select is(
  (select public.daily_puzzle('theme', last_open + 1) from clock), '[]'::jsonb,
  'and so is its theme'
);
select is(
  (select public.daily_puzzle('pulse', first_open - 1) from clock), '[]'::jsonb,
  'a date that has ended everywhere is refused'
);
-- PostgREST lets a caller choose the session's time zone (Prefer: timezone=...), so it must not move the rule.
set local timezone to 'Pacific/Kiritimati';
select is(
  (select public.daily_puzzle('pulse', last_open + 1) from clock), '[]'::jsonb,
  'a time zone sent by the visitor opens nothing (ahead)'
);
set local timezone to 'Etc/GMT-14';
select is(
  (select jsonb_array_length(public.daily_puzzle('pulse', last_open)) from clock), 2,
  'nor does it close a date that is open'
);
set local timezone to 'UTC';
select is(public.daily_puzzle('pulse', 'infinity'), '[]'::jsonb, 'no end of time either');
select is(public.daily_puzzle('pulse', null), '[]'::jsonb, 'no date, no puzzle');

select results_eq(
  $$ select entry -> 'puzzle' ->> 'level' from clock, jsonb_array_elements(public.daily_puzzle('cueword', first_open)) entry
     where entry ->> 'game' = 'cueword' $$,
  $$ values ('easy'), ('hard'), ('mid') $$,
  'the crossword comes with every level loaded for the day'
);
select results_eq(
  $$ select distinct entry ->> 'game' from clock, jsonb_array_elements(public.daily_puzzle('cueword', first_open)) entry order by 1 $$,
  $$ values ('cueword'), ('theme') $$,
  'and never with another game''s puzzle'
);
select is(
  (select jsonb_array_length(public.daily_puzzle('suture', first_open)) from clock), 1,
  'a game with nothing loaded gets the theme alone'
);
select is(
  (select jsonb_array_length(public.daily_puzzle('theme', first_open)) from clock), 1,
  'asking for the theme gives the theme alone'
);
select is(
  (select jsonb_array_length(public.daily_puzzle($$pulse' or '1'='1$$, first_open)) from clock), 1,
  'an unknown game gets no puzzle'
);
select is(
  (select jsonb_array_length(public.daily_puzzle(null, first_open)) from clock), 1,
  'and neither does no game'
);

-- ---- What the browser may keep.
set local "response.headers" to '';
select is(
  (select public.daily_puzzle('pulse', last_open + 1) from clock), '[]'::jsonb, 'an empty answer'
);
select is(current_setting('response.headers', true), '', 'is not kept, and says nothing about what is loaded');
select isnt((select public.daily_puzzle('pulse', first_open) from clock), '[]'::jsonb, 'a real answer');
select is(
  current_setting('response.headers', true)::jsonb, '[{"Cache-Control": "public, max-age=3600"}]'::jsonb,
  'is kept for an hour'
);

-- ---- Signed in: the same rules, no more.
set local role authenticated;
set local "request.jwt.claims" to '{"sub": "00000000-0000-4000-8000-000000000001", "role": "authenticated"}';
set local "request.jwt.claim.sub" to '00000000-0000-4000-8000-000000000001';
select throws_ok($$ select puzzle from public.daily_puzzles $$, '42501', null, 'a signed-in student cannot read the table');
select is(
  (select public.daily_puzzle('pulse', last_open + 1) from clock), '[]'::jsonb,
  'a signed-in student cannot get a date that has not begun anywhere'
);

select * from finish();
rollback;
