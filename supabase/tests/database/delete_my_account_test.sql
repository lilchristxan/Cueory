-- delete_my_account (Task 60): only a signed-in student can run it, it deletes that student's account and every row
-- Cueory keeps about them in every table, it leaves every other student's rows alone, it refuses when signed out, and
-- running it again is safe. Run by `supabase test db` on a throwaway local database; the students and rows below exist
-- only inside this test.
begin;
create extension if not exists pgtap with schema extensions;
select plan(44);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'one@example.com'),
  ('00000000-0000-4000-8000-000000000002', 'two@example.com');

-- A published question, so the students have something to have studied.
insert into public.concepts (id, slug, title, published) values
  ('00000000-0000-4000-8000-0000000000c1', 'sample-concept', 'sample concept', true);
insert into public.sources (id, slug, title, publisher, url, license, published) values
  ('00000000-0000-4000-8000-0000000000a1', 'sample-book', 'a sample book', 'sample publisher',
   'https://example.com/book', 'CC BY 4.0', true);
insert into public.items (id, concept_id, type) values
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000c1', 'single');
insert into public.item_versions (id, item_id, version, stem, source_id) values
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000e1', 1, 'sample stem',
   '00000000-0000-4000-8000-0000000000a1');
insert into public.item_choices (item_version_id, choice_id, text) values
  ('00000000-0000-4000-8000-0000000000f1', 'a', 'sample a'), ('00000000-0000-4000-8000-0000000000f1', 'b', 'sample b');
insert into public.item_answers (item_version_id, choice_id, is_correct, rationale) values
  ('00000000-0000-4000-8000-0000000000f1', 'a', true, 'sample why a'),
  ('00000000-0000-4000-8000-0000000000f1', 'b', false, 'sample why b');
update public.item_versions set status = 'published' where id = '00000000-0000-4000-8000-0000000000f1';

-- Both students have rows in every table that holds a student's rows (their profiles came with their accounts).
update public.profiles set display_name = 'student ' || right(id::text, 1);
insert into public.attempts (user_id, item_version_id, picked, correct)
  select u, '00000000-0000-4000-8000-0000000000f1', array['a'], true
  from unnest(array['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002']::uuid[]) u,
       generate_series(1, 2);
insert into public.review_state (user_id, item_id, level, last_reviewed, next_review)
  select u, '00000000-0000-4000-8000-0000000000e1', 1, current_date, current_date + 3
  from unnest(array['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002']::uuid[]) u;
insert into public.exam_plans (user_id, course, exam_date)
  select u, c, current_date + 30
  from unnest(array['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002']::uuid[]) u,
       unnest(array['fundamentals', 'med-surg-1']) c;
insert into public.adaptive_block_progress (user_id, block_id, stage)
  select u, 'M05-L02', 'adaptive'
  from unnest(array['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002']::uuid[]) u;
insert into public.adaptive_objective_progress (user_id, objective_id, right_count, wrong_count, last_correct)
  select u, 'M05-L02-O01', 2, 1, true
  from unnest(array['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002']::uuid[]) u;
insert into public.adaptive_study_days (user_id, day)
  select u, current_date - n
  from unnest(array['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002']::uuid[]) u,
       generate_series(0, 1) n;
insert into public.flags (user_id, page, item_id, item_version_id, reason, comment)
  select u, '/learn/sample', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', 'typo', 'sample'
  from unnest(array['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002']::uuid[]) u;
-- Both are on the admin list too (Task 65), only so this test covers that table; deleting an account removes it.
insert into public.admins (user_id)
  select u from unnest(array['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002']::uuid[]) u;
insert into public.study_events (user_id, item_id, item_version_id, kind, ms_on_item, at)
  select u, '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', 'answered', 1000,
         now() - make_interval(mins => n)
  from unnest(array['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002']::uuid[]) u,
       generate_series(1, 3) n;

-- Notebooks, pages and saved clips (20261218090000): one notebook, two pages (one under the other) and one clip each.
insert into public.notebooks (id, user_id, kind, course_id, title)
  select ('00000000-0000-4000-8000-0000000001' || right(u::text, 2))::uuid, u, 'course', 'fundamentals', 'Fundamentals'
  from unnest(array['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002']::uuid[]) u;
insert into public.pages (id, user_id, notebook_id, parent_id, title, doc)
  select ('00000000-0000-4000-8000-0000000002' || right(u::text, 2))::uuid, u,
         ('00000000-0000-4000-8000-0000000001' || right(u::text, 2))::uuid, null, 'Sample page', '{"type": "doc"}'
  from unnest(array['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002']::uuid[]) u;
insert into public.pages (id, user_id, notebook_id, parent_id, title, doc)
  select ('00000000-0000-4000-8000-0000000003' || right(u::text, 2))::uuid, u,
         ('00000000-0000-4000-8000-0000000001' || right(u::text, 2))::uuid,
         ('00000000-0000-4000-8000-0000000002' || right(u::text, 2))::uuid, 'Sample child page', '{"type": "doc"}'
  from unnest(array['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002']::uuid[]) u;
insert into public.clips (user_id, page_id, kind, text_content, source_path, source_title)
  select u, ('00000000-0000-4000-8000-0000000002' || right(u::text, 2))::uuid, 'text', 'sample clip', '/learn/sample', 'Sample'
  from unnest(array['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002']::uuid[]) u;

-- How many rows one person has in each table that references auth.users, found from the foreign keys themselves, so a
-- table added later is counted without changing this function.
create function pg_temp.rows_for(p_uid uuid)
returns table (relation text, n bigint)
language plpgsql
as $f$
declare
  r record;
begin
  for r in
    select ns.nspname, cl.relname, a.attname
    from pg_constraint c
    join pg_class cl on cl.oid = c.conrelid
    join pg_namespace ns on ns.oid = cl.relnamespace
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'auth.users'::regclass and ns.nspname = 'public'
    order by cl.relname
  loop
    relation := r.nspname || '.' || r.relname;
    execute format('select count(*) from %I.%I where %I = $1', r.nspname, r.relname, r.attname) into n using p_uid;
    return next;
  end loop;
end
$f$;

-- Signs in with a freshly issued JWT but an authentication event that can be older. A token refresh
-- advances iat without advancing the signed password AMR timestamp. Null age means no AMR.
create function pg_temp.sign_in(p_uid uuid, age integer)
returns void
language sql
as $f$
  select set_config('request.jwt.claims',
    (jsonb_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal1',
                        'iat', extract(epoch from now())::bigint)
      || case when age is null then '{}'::jsonb
              else jsonb_build_object('amr', jsonb_build_array(
                jsonb_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint - age))) end)::text, true),
    set_config('request.jwt.claim.sub', p_uid::text, true);
$f$;

-- ---- Who may do what.
select ok(
  has_function_privilege('authenticated', 'public.delete_my_account(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.delete_my_account(uuid)', 'execute'),
  'signed-in students can run delete_my_account and signed-out visitors cannot'
);
select ok(
  (select prosecdef from pg_proc where oid = 'public.delete_my_account(uuid)'::regprocedure)
    and (select proconfig @> array['search_path=""'] from pg_proc where oid = 'public.delete_my_account(uuid)'::regprocedure),
  'delete_my_account is security definer with an empty search_path'
);
select results_eq(
  $$ select pg_get_function_identity_arguments('public.delete_my_account(uuid)'::regprocedure) $$,
  $$ values ('expected_user_id uuid') $$, 'it takes only the account id the page shows, which must equal the signed-in account'
);

-- ---- Every table that holds a student's rows goes with the account.
-- The tables that reference auth.users. A migration that adds one must add it here and seed a row for it above, so a
-- reviewer sees that delete-my-account covers it.
select results_eq(
  $$ select array_agg(relation order by relation) from pg_temp.rows_for('00000000-0000-4000-8000-000000000001') $$,
  $$ values (array['public.adaptive_block_progress', 'public.adaptive_objective_progress', 'public.adaptive_study_days',
                   'public.admins', 'public.attempts', 'public.clips', 'public.exam_plans', 'public.flags', 'public.notebooks',
                   'public.pages', 'public.profiles', 'public.review_state', 'public.study_events']) $$,
  'the tables that reference auth.users are exactly the ones this test covers'
);
select is_empty(
  $$ select c.conrelid::regclass::text || ' ' || c.conname
     from pg_constraint c
     join pg_class cl on cl.oid = c.conrelid
     join pg_namespace ns on ns.oid = cl.relnamespace
     where c.contype = 'f' and c.confrelid = 'auth.users'::regclass and ns.nspname = 'public'
       and (c.confdeltype <> 'c' or cardinality(c.conkey) <> 1) $$,
  'every foreign key from public to auth.users is one column and deletes with the account (on delete cascade)'
);
select is_empty(
  $$ select relation from pg_temp.rows_for('00000000-0000-4000-8000-000000000001') where n = 0
     union all
     select relation from pg_temp.rows_for('00000000-0000-4000-8000-000000000002') where n = 0 $$,
  'before: both students have rows in every one of those tables'
);

-- ---- Signed out.
set local role anon;
set local "request.jwt.claims" to '{"role": "anon"}';
set local "request.jwt.claim.sub" to '';
select throws_ok(
  $$ select public.delete_my_account('00000000-0000-4000-8000-000000000001'::uuid) $$, '42501', null, 'a signed-out visitor cannot run delete_my_account'
);

-- The authenticated role with no student in the request (no sub) is refused by the function itself.
set local role authenticated;
set local "request.jwt.claims" to '{"role": "authenticated"}';
set local "request.jwt.claim.sub" to '';
select throws_ok(
  $$ select public.delete_my_account('00000000-0000-4000-8000-000000000001'::uuid) $$, '28000', 'sign in to delete your account',
  'with no one signed in it refuses, with a plain message'
);

reset role;
select results_eq(
  $$ select count(*)::int from auth.users $$, $$ values (2) $$, 'a refused call deletes no account'
);
select is_empty(
  $$ select relation from pg_temp.rows_for('00000000-0000-4000-8000-000000000001') where n = 0
     union all
     select relation from pg_temp.rows_for('00000000-0000-4000-8000-000000000002') where n = 0 $$,
  'and no rows'
);

-- ---- An authentication older than ten minutes is refused even after a JWT token refresh (Task 725).
select pg_temp.sign_in('00000000-0000-4000-8000-000000000001', 601);
set local role authenticated;
select throws_ok(
  $$ select public.delete_my_account('00000000-0000-4000-8000-000000000001'::uuid) $$, '28R01', 'please sign in again to delete your account',
  'a newly issued token with eleven-minute-old password authentication is refused'
);
reset role;
select pg_temp.sign_in('00000000-0000-4000-8000-000000000001', 3600);
set local role authenticated;
select throws_ok(
  $$ select public.delete_my_account('00000000-0000-4000-8000-000000000001'::uuid) $$, '28R01', 'please sign in again to delete your account',
  'a refreshed token does not renew a one-hour-old password authentication'
);
reset role;
select pg_temp.sign_in('00000000-0000-4000-8000-000000000001', null);
set local role authenticated;
select throws_ok(
  $$ select public.delete_my_account('00000000-0000-4000-8000-000000000001'::uuid) $$, '28R01', 'please sign in again to delete your account',
  'a token without a server-signed authentication event is refused'
);
reset role;
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-4000-8000-000000000001", "role": "authenticated", "iat": 1794860000, "amr": [{"method":"password","timestamp":"now"}]}', true);
set local role authenticated;
select throws_ok(
  $$ select public.delete_my_account('00000000-0000-4000-8000-000000000001'::uuid) $$, '28R01', 'please sign in again to delete your account',
  'an AMR authentication timestamp that is not numeric is refused'
);
reset role;
select results_eq(
  $$ select count(*)::int from auth.users $$, $$ values (2) $$, 'a refused stale authentication event deletes no account'
);
select is_empty(
  $$ select relation from pg_temp.rows_for('00000000-0000-4000-8000-000000000001') where n = 0 $$,
  'and none of that student''s rows'
);
select ok(
  (select prosrc from pg_proc where oid = 'public.delete_my_account(uuid)'::regprocedure) like '%max_age_seconds constant integer := 600%',
  'the signed authentication-event limit is ten minutes'
);

-- ---- Identity binding (Task 206): a fresh session for student one cannot delete a different account.
select pg_temp.sign_in('00000000-0000-4000-8000-000000000001', 0);
set local role authenticated;
select throws_ok(
  $$ select public.delete_my_account('00000000-0000-4000-8000-000000000002'::uuid) $$, '28000',
  'the account signed in on this device changed; nothing was deleted',
  'naming another account is refused, even with a fresh token'
);
select throws_ok(
  $$ select public.delete_my_account(null) $$, '28000',
  'the account signed in on this device changed; nothing was deleted',
  'naming no account is refused'
);
reset role;
select results_eq(
  $$ select count(*)::int from auth.users $$, $$ values (2) $$, 'a mismatched id deletes no account'
);

-- ---- Student one deletes their account, with a password event recorded nine minutes ago.
select pg_temp.sign_in('00000000-0000-4000-8000-000000000001', 540);
set local role authenticated;
select lives_ok($$ select public.delete_my_account('00000000-0000-4000-8000-000000000001'::uuid) $$, 'a signed-in student with recent server-signed password authentication can delete their own account');

reset role;
select is_empty(
  $$ select id from auth.users where id = '00000000-0000-4000-8000-000000000001' $$, 'their account is gone'
);
select is_empty(
  $$ select relation || ': ' || n from pg_temp.rows_for('00000000-0000-4000-8000-000000000001') where n <> 0 $$,
  'no row of theirs is left in any table that references auth.users'
);
select is_empty($$ select 1 from public.profiles where id = '00000000-0000-4000-8000-000000000001' $$, 'their profile is gone');
select is_empty($$ select 1 from public.attempts where user_id = '00000000-0000-4000-8000-000000000001' $$, 'their attempts are gone');
select is_empty($$ select 1 from public.review_state where user_id = '00000000-0000-4000-8000-000000000001' $$, 'their review state is gone');
select is_empty($$ select 1 from public.exam_plans where user_id = '00000000-0000-4000-8000-000000000001' $$, 'their exam plans are gone');
select is_empty($$ select 1 from public.flags where user_id = '00000000-0000-4000-8000-000000000001' $$, 'the reports they sent are gone');
select is_empty($$ select 1 from public.study_events where user_id = '00000000-0000-4000-8000-000000000001' $$, 'their study events are gone');
select is_empty($$ select 1 from public.adaptive_block_progress where user_id = '00000000-0000-4000-8000-000000000001' $$, 'their adaptive block progress is gone');
select is_empty($$ select 1 from public.adaptive_objective_progress where user_id = '00000000-0000-4000-8000-000000000001' $$, 'their adaptive objective progress is gone');
select is_empty($$ select 1 from public.adaptive_study_days where user_id = '00000000-0000-4000-8000-000000000001' $$, 'their adaptive study days are gone');
select is_empty($$ select 1 from public.notebooks where user_id = '00000000-0000-4000-8000-000000000001' $$, 'their notebooks are gone');
select is_empty($$ select 1 from public.pages where user_id = '00000000-0000-4000-8000-000000000001' $$, 'their notebook pages are gone');
select is_empty($$ select 1 from public.clips where user_id = '00000000-0000-4000-8000-000000000001' $$, 'their saved clips are gone');

-- ---- Student two is untouched.
select results_eq(
  $$ select relation, n::int from pg_temp.rows_for('00000000-0000-4000-8000-000000000002') order by relation $$,
  $$ values ('public.adaptive_block_progress', 1), ('public.adaptive_objective_progress', 1), ('public.adaptive_study_days', 2),
            ('public.admins', 1), ('public.attempts', 2), ('public.clips', 1), ('public.exam_plans', 2), ('public.flags', 1),
            ('public.notebooks', 1), ('public.pages', 2), ('public.profiles', 1), ('public.review_state', 1),
            ('public.study_events', 3) $$,
  'another student keeps every row they had'
);
select results_eq(
  $$ select display_name from public.profiles where id = '00000000-0000-4000-8000-000000000002' $$,
  $$ values ('student 2') $$, 'and their profile as it was'
);
select isnt_empty(
  $$ select id from auth.users where id = '00000000-0000-4000-8000-000000000002' $$, 'and their account'
);
select results_eq(
  $$ select (select count(*) from public.items)::int, (select count(*) from public.item_versions)::int,
            (select count(*) from public.item_answers)::int $$,
  $$ values (1, 1, 2) $$, 'the questions themselves are untouched'
);

-- ---- Running it again is safe.
set local role authenticated;
select lives_ok(
  $$ select public.delete_my_account('00000000-0000-4000-8000-000000000001'::uuid) $$,
  'calling it again with the same (still unexpired) sign-in does not fail'
);
reset role;
select is_empty(
  $$ select relation || ': ' || n from pg_temp.rows_for('00000000-0000-4000-8000-000000000001') where n <> 0 $$,
  'and leaves nothing of theirs behind'
);
select results_eq(
  $$ select count(*)::int from auth.users $$, $$ values (1) $$, 'and deletes no other account'
);

-- ---- Student two deletes theirs too, with a token issued just now.
select pg_temp.sign_in('00000000-0000-4000-8000-000000000002', 0);
set local role authenticated;
select lives_ok($$ select public.delete_my_account('00000000-0000-4000-8000-000000000002'::uuid) $$, 'a second student with a fresh token can delete their own account');
reset role;
select is_empty(
  $$ select relation || ': ' || n from pg_temp.rows_for('00000000-0000-4000-8000-000000000002') where n <> 0 $$,
  'and nothing of theirs is left either'
);

select * from finish();
rollback;
