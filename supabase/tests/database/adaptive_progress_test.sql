-- Adaptive progress (D-pending, progress storage): each student reads, writes, resets and exports only their own rows
-- in adaptive_block_progress, adaptive_objective_progress and adaptive_study_days; signed-out visitors get nothing; ids
-- must be curriculum draft 4 ids; counts are never negative; stages are the Stage type in module-path.ts. Deleting an
-- account removes these rows too: that is proved in delete_my_account_test.sql, which lists every table that references
-- auth.users. Run by `supabase test db` on a throwaway local database; the students and rows exist only in this test.
begin;
create extension if not exists pgtap with schema extensions;
select plan(65);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'one@example.com'),
  ('00000000-0000-4000-8000-000000000002', 'two@example.com');

-- Student two already has progress; student one must never see or change it.
insert into public.adaptive_block_progress (user_id, block_id, stage)
  values ('00000000-0000-4000-8000-000000000002', 'M05-L02', 'ready');
insert into public.adaptive_objective_progress (user_id, objective_id, right_count, wrong_count, last_correct)
  values ('00000000-0000-4000-8000-000000000002', 'M05-L02-O01', 4, 0, true);
insert into public.adaptive_study_days (user_id, day)
  values ('00000000-0000-4000-8000-000000000002', current_date);

-- ---- Who is granted what, and row-level security is on.
select table_privs_are('public', 'adaptive_block_progress', 'anon', array[]::text[], 'visitors have no access to block progress');
select table_privs_are('public', 'adaptive_objective_progress', 'anon', array[]::text[], 'visitors have no access to objective progress');
select table_privs_are('public', 'adaptive_study_days', 'anon', array[]::text[], 'visitors have no access to study days');
select table_privs_are('public', 'adaptive_block_progress', 'authenticated', array['DELETE', 'SELECT'],
  'students have no table-wide write access to block progress');
select table_privs_are('public', 'adaptive_objective_progress', 'authenticated', array['DELETE', 'SELECT'],
  'students have no table-wide write access to objective progress');
select table_privs_are('public', 'adaptive_study_days', 'authenticated', array['DELETE', 'SELECT'],
  'students have no table-wide write access to study days (and cannot update them at all)');
select column_privs_are('public', 'adaptive_block_progress', 'block_id', 'authenticated', array['INSERT', 'SELECT'],
  'a student names the block when adding a row but cannot move it later');
select column_privs_are('public', 'adaptive_block_progress', 'module_id', 'authenticated', array['SELECT'],
  'a student cannot write the module, which is worked out from the block');
select column_privs_are('public', 'adaptive_block_progress', 'stage', 'authenticated', array['INSERT', 'SELECT', 'UPDATE'],
  'a student can set and change the stage');
select column_privs_are('public', 'adaptive_objective_progress', 'objective_id', 'authenticated', array['INSERT', 'SELECT'],
  'a student names the objective when adding a row but cannot move it later');
select column_privs_are('public', 'adaptive_objective_progress', 'right_count', 'authenticated', array['INSERT', 'SELECT', 'UPDATE'],
  'a student can set and change the counts');
select results_eq(
  $$ select relname::text collate "default" from pg_class
     where relnamespace = 'public'::regnamespace and relname like 'adaptive\_%' and relkind = 'r' and relrowsecurity
     order by relname $$,
  $$ values ('adaptive_block_progress'), ('adaptive_objective_progress'), ('adaptive_study_days') $$,
  'row-level security is on for every adaptive table'
);
select results_eq(
  $$ select count(*)::int from pg_policies
     where schemaname = 'public' and policyname like 'opt-in MFA required for adaptive\_%' and permissive = 'RESTRICTIVE' $$,
  $$ values (3) $$,
  'every adaptive table carries the opt-in two-factor rule'
);
select results_eq(
  $$ select count(*)::int from pg_policies
     where schemaname = 'public' and tablename like 'adaptive\_%' and permissive = 'PERMISSIVE' and roles <> array['authenticated']::name[] $$,
  $$ values (0) $$,
  'every permissive policy on the adaptive tables is for signed-in students only'
);

-- ---- Signed out.
set local role anon;
set local "request.jwt.claims" to '{"role": "anon"}';
set local "request.jwt.claim.sub" to '';
select throws_ok($$ select user_id from public.adaptive_block_progress $$, '42501', null, 'visitors cannot read block progress');
select throws_ok($$ select user_id from public.adaptive_objective_progress $$, '42501', null, 'visitors cannot read objective progress');
select throws_ok($$ select user_id from public.adaptive_study_days $$, '42501', null, 'visitors cannot read study days');
select throws_ok(
  $$ insert into public.adaptive_block_progress (block_id, stage) values ('M05-L02', 'input') $$,
  '42501', null, 'visitors cannot add block progress'
);
select throws_ok($$ delete from public.adaptive_study_days $$, '42501', null, 'visitors cannot delete study days');

-- ---- Student one.
set local role authenticated;
set local "request.jwt.claims" to '{"sub": "00000000-0000-4000-8000-000000000001", "role": "authenticated"}';
set local "request.jwt.claim.sub" to '00000000-0000-4000-8000-000000000001';

select lives_ok(
  $$ insert into public.adaptive_block_progress (block_id, stage) values ('M05-L02', 'input') $$,
  'a student can add block progress'
);
select results_eq(
  $$ select user_id::text, module_id from public.adaptive_block_progress $$,
  $$ values ('00000000-0000-4000-8000-000000000001', 'M05') $$,
  'the row is filled in with the signed-in student, the module is worked out from the block, and only their row is visible'
);
select lives_ok(
  $$ insert into public.adaptive_block_progress (block_id, stage, wants_deeper)
     values ('M05-L02', 'deeper', true)
     on conflict (user_id, block_id) do update set stage = excluded.stage, wants_deeper = excluded.wants_deeper $$,
  'a student can save progress with an upsert'
);
select results_eq(
  $$ select stage, wants_deeper from public.adaptive_block_progress $$, $$ values ('deeper', true) $$,
  'the upsert changed the one row, not added another'
);
select lives_ok(
  $$ insert into public.adaptive_block_progress (user_id, block_id, stage)
     values ('00000000-0000-4000-8000-000000000001', 'MH1-L02', 'practice'), ('00000000-0000-4000-8000-000000000001', 'X1-L01', 'input') $$,
  'a student can bind rows to their own account explicitly, and the other draft 4 id shapes (MH1, X1) are accepted'
);
select lives_ok(
  $$ insert into public.adaptive_objective_progress (objective_id, right_count, wrong_count, last_correct)
     values ('M05-L02-O01', 1, 0, true) $$,
  'a student can add objective progress'
);
select results_eq(
  $$ select block_id from public.adaptive_objective_progress $$, $$ values ('M05-L02') $$,
  'the objective''s block is worked out from its id'
);
select lives_ok(
  $$ insert into public.adaptive_objective_progress (objective_id, right_count, wrong_count, last_correct)
     values ('M05-L02-O01', 3, 2, false)
     on conflict (user_id, objective_id) do update
       set right_count = excluded.right_count, wrong_count = excluded.wrong_count, last_correct = excluded.last_correct $$,
  'a student can save objective counts with an upsert'
);
select lives_ok(
  $$ insert into public.adaptive_study_days (day) values (current_date), (current_date - 1) $$,
  'a student can add study days'
);
select throws_ok(
  $$ insert into public.adaptive_study_days (day) values (current_date) $$, '23505', null, 'a day is stored once per student'
);

-- Own rows only: reading.
select results_eq(
  $$ select count(*)::int from public.adaptive_block_progress where user_id = '00000000-0000-4000-8000-000000000002' $$,
  $$ values (0) $$, 'a student cannot read another student''s block progress'
);
select results_eq(
  $$ select count(*)::int from public.adaptive_objective_progress where user_id = '00000000-0000-4000-8000-000000000002' $$,
  $$ values (0) $$, 'a student cannot read another student''s objective progress'
);
select results_eq(
  $$ select count(*)::int from public.adaptive_study_days where user_id = '00000000-0000-4000-8000-000000000002' $$,
  $$ values (0) $$, 'a student cannot read another student''s study days'
);
-- The export reads exactly these columns (src/islands/exportload.ts), and sees only the signed-in student's rows.
select results_eq(
  $$ select (select count(*) from (select id, block_id, module_id, stage, wants_deeper, last_activity_at, created_at, updated_at
                                   from public.adaptive_block_progress) a)::int,
            (select count(*) from (select id, objective_id, block_id, right_count, wrong_count, last_correct, last_activity_at,
                                          created_at, updated_at from public.adaptive_objective_progress) b)::int,
            (select count(*) from (select id, day, created_at from public.adaptive_study_days) c)::int $$,
  $$ values (3, 1, 2) $$,
  'export-my-data reads all three tables and gets exactly the student''s own rows'
);

-- Own rows only: writing.
select throws_ok(
  $$ insert into public.adaptive_block_progress (user_id, block_id, stage)
     values ('00000000-0000-4000-8000-000000000002', 'M06-L01', 'input') $$,
  '42501', null, 'a student cannot add block progress for another student'
);
select throws_ok(
  $$ insert into public.adaptive_objective_progress (user_id, objective_id, right_count, wrong_count, last_correct)
     values ('00000000-0000-4000-8000-000000000002', 'M06-L01-O01', 1, 0, true) $$,
  '42501', null, 'a student cannot add objective progress for another student'
);
select throws_ok(
  $$ insert into public.adaptive_study_days (user_id, day) values ('00000000-0000-4000-8000-000000000002', current_date - 5) $$,
  '42501', null, 'a student cannot add a study day for another student'
);
select throws_ok(
  $$ update public.adaptive_block_progress set user_id = '00000000-0000-4000-8000-000000000002' $$,
  '42501', null, 'a student cannot hand a row to another student'
);
select throws_ok(
  $$ update public.adaptive_block_progress set block_id = 'M06-L01' $$, '42501', null, 'a student cannot move a row to another block'
);
select throws_ok(
  $$ update public.adaptive_objective_progress set objective_id = 'M06-L01-O01' $$, '42501', null, 'a student cannot move a row to another objective'
);
select results_eq(
  $$ with changed as (
       update public.adaptive_block_progress set stage = 'complete' where user_id = '00000000-0000-4000-8000-000000000002' returning 1)
     select count(*)::int from changed $$,
  $$ values (0) $$, 'updating another student''s block progress changes nothing'
);
select results_eq(
  $$ with changed as (
       update public.adaptive_objective_progress set right_count = 999 where user_id = '00000000-0000-4000-8000-000000000002' returning 1)
     select count(*)::int from changed $$,
  $$ values (0) $$, 'updating another student''s objective progress changes nothing'
);
select results_eq(
  $$ with gone as (delete from public.adaptive_block_progress where user_id = '00000000-0000-4000-8000-000000000002' returning 1)
     select count(*)::int from gone $$,
  $$ values (0) $$, 'deleting another student''s block progress deletes nothing'
);
select results_eq(
  $$ with gone as (delete from public.adaptive_objective_progress where user_id = '00000000-0000-4000-8000-000000000002' returning 1)
     select count(*)::int from gone $$,
  $$ values (0) $$, 'deleting another student''s objective progress deletes nothing'
);
select results_eq(
  $$ with gone as (delete from public.adaptive_study_days where user_id = '00000000-0000-4000-8000-000000000002' returning 1)
     select count(*)::int from gone $$,
  $$ values (0) $$, 'deleting another student''s study days deletes nothing'
);

-- Shapes the database checks.
select throws_ok(
  $$ insert into public.adaptive_block_progress (block_id, stage) values ('U03-T02-L01', 'input') $$,
  '23514', null, 'a legacy lesson id is not a draft 4 block id'
);
select throws_ok(
  $$ insert into public.adaptive_block_progress (block_id, stage) values ('M5-L2', 'input') $$,
  '23514', null, 'a block id must have two-digit module and lesson numbers'
);
select throws_ok(
  $$ insert into public.adaptive_block_progress (block_id, stage) values ('M05-L02-O01', 'input') $$,
  '23514', null, 'an objective id is not a block id'
);
select throws_ok(
  $$ insert into public.adaptive_block_progress (block_id, stage) values ('M06-L01', 'finished') $$,
  '23514', null, 'a stage must be one of the module path''s stages'
);
select throws_ok(
  $$ insert into public.adaptive_block_progress (block_id, stage, last_activity_at) values ('M06-L01', 'input', now() + interval '30 days') $$,
  '23514', null, 'a last activity in the future is refused'
);
select throws_ok(
  $$ insert into public.adaptive_objective_progress (objective_id, right_count, wrong_count, last_correct)
     values ('M05-L02', 1, 0, true) $$,
  '23514', null, 'a block id is not an objective id'
);
select throws_ok(
  $$ insert into public.adaptive_objective_progress (objective_id, right_count, wrong_count, last_correct)
     values ('M06-L01-O01', -1, 1, false) $$,
  '23514', null, 'a negative count is refused'
);
select throws_ok(
  $$ insert into public.adaptive_objective_progress (objective_id, right_count, wrong_count, last_correct)
     values ('M06-L01-O01', 1, 0, false) $$,
  '23514', null, 'a last answer marked wrong with no wrong answers is refused'
);
select throws_ok(
  $$ insert into public.adaptive_objective_progress (objective_id, right_count, wrong_count, last_correct)
     values ('M06-L01-O01', 0, 0, true) $$,
  '23514', null, 'a last answer marked right with no right answers is refused'
);
select throws_ok(
  $$ insert into public.adaptive_study_days (day) values (current_date + 10) $$,
  '23514', null, 'a study day in the future is refused'
);
select throws_ok(
  $$ insert into public.adaptive_study_days (day) values (current_date - 4000) $$,
  '23514', null, 'a study day more than ten years ago is refused'
);

-- Caps: a student has hundreds of blocks and a few thousand objectives, not millions of rows.
select lives_ok(
  $$ insert into public.adaptive_block_progress (block_id, stage)
     select 'M' || lpad(m::text, 2, '0') || '-L' || lpad(l::text, 2, '0'), 'input'
     from generate_series(10, 99) m, generate_series(0, 5) l
     where (m * 6 + l) < 10 * 6 + 497 $$,
  'a student can have 500 lesson blocks'
);
select results_eq($$ select count(*)::int from public.adaptive_block_progress $$, $$ values (500) $$, 'and has exactly 500');
select throws_ok(
  $$ insert into public.adaptive_block_progress (block_id, stage) values ('M00-L00', 'input') $$,
  '54000', null, 'but not a 501st'
);
select lives_ok(
  $$ insert into public.adaptive_block_progress (block_id, stage) values ('M05-L02', 'complete')
     on conflict (user_id, block_id) do update set stage = excluded.stage $$,
  'at 500 blocks, an upsert of a block the student already has is allowed'
);
select lives_ok(
  $$ insert into public.adaptive_objective_progress (objective_id, right_count, wrong_count, last_correct)
     select 'M' || lpad(m::text, 2, '0') || '-L' || lpad(l::text, 2, '0') || '-O01', 1, 0, true
     from generate_series(0, 99) m, generate_series(0, 29) l
     where not (m = 5 and l = 2) $$,
  'a student can have 3000 objectives'
);
select throws_ok(
  $$ insert into public.adaptive_objective_progress (objective_id, right_count, wrong_count, last_correct)
     values ('M00-L00-O02', 1, 0, true) $$,
  '54000', null, 'but not a 3001st'
);

-- ---- Reset: a student deletes their own adaptive progress, and only theirs.
select lives_ok(
  $$ delete from public.adaptive_block_progress; delete from public.adaptive_objective_progress; delete from public.adaptive_study_days $$,
  'a student can reset their own adaptive progress'
);
select results_eq(
  $$ select (select count(*) from public.adaptive_block_progress)::int + (select count(*) from public.adaptive_objective_progress)::int
            + (select count(*) from public.adaptive_study_days)::int $$,
  $$ values (0) $$, 'and none of it is left for them'
);

-- ---- Student two is untouched.
reset role;
select results_eq(
  $$ select (select count(*) from public.adaptive_block_progress where user_id = '00000000-0000-4000-8000-000000000002')::int,
            (select count(*) from public.adaptive_objective_progress where user_id = '00000000-0000-4000-8000-000000000002')::int,
            (select count(*) from public.adaptive_study_days where user_id = '00000000-0000-4000-8000-000000000002')::int $$,
  $$ values (1, 1, 1) $$, 'student one''s reset left student two''s progress alone'
);
select results_eq(
  $$ select stage, right_count from public.adaptive_block_progress b
       join public.adaptive_objective_progress o using (user_id)
     where user_id = '00000000-0000-4000-8000-000000000002' $$,
  $$ values ('ready', 4) $$, 'as it was'
);

select * from finish();
rollback;
