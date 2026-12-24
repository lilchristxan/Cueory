-- Notebooks, pages and saved clips (20261218090000_notebooks_pages_clips.sql): each student reads and writes only their
-- own; signed-out visitors get nothing; save_page and save_clip check what they are given; one level of child pages;
-- a save from an older copy of a page is refused; the size and row caps hold; deleting an account removes everything. Run by `supabase test db` on a throwaway local
-- database; the students and rows below exist only inside this test.
begin;
create extension if not exists pgtap with schema extensions;
select plan(93);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-4000-8000-000000000001', 'one@example.com', now()),
  ('00000000-0000-4000-8000-000000000002', 'two@example.com', now()),
  ('00000000-0000-4000-8000-000000000003', 'three@example.com', now()),
  ('00000000-0000-4000-8000-000000000004', 'four@example.com', now()),
  ('00000000-0000-4000-8000-000000000005', 'five@example.com', now());

create function pg_temp.as_student(n int)
returns void
language sql
as $f$
  select set_config('request.jwt.claims',
           jsonb_build_object('sub', '00000000-0000-4000-8000-00000000000' || n, 'role', 'authenticated', 'aal', 'aal1')::text, true),
         set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000' || n, true);
$f$;

-- ---- Who may do what.
select table_privs_are('public', 'notebooks', 'anon', array[]::text[], 'visitors have no access to notebooks');
select table_privs_are('public', 'pages', 'anon', array[]::text[], 'visitors have no access to pages');
select table_privs_are('public', 'clips', 'anon', array[]::text[], 'visitors have no access to clips');
select ok(
  (select bool_and(c.relrowsecurity) from pg_class c where c.oid in ('public.notebooks'::regclass, 'public.pages'::regclass, 'public.clips'::regclass)),
  'row-level security is on for all three tables'
);
select results_eq(
  $$ select count(*)::int from pg_policies
     where schemaname = 'public' and tablename in ('notebooks', 'pages', 'clips') and 'anon' = any(roles) $$,
  $$ values (0) $$, 'no policy lets signed-out visitors in'
);
select results_eq(
  $$ select count(distinct tablename)::int from pg_policies
     where schemaname = 'public' and tablename in ('notebooks', 'pages', 'clips') and permissive = 'RESTRICTIVE' and cmd = 'ALL'
       and roles = array['authenticated']::name[] and qual like '%app_private.mfa_access_allowed()%'
       and with_check like '%app_private.mfa_access_allowed()%' $$,
  $$ values (3) $$, 'all three keep the opt-in two-factor rule'
);
select ok(
  has_function_privilege('authenticated', 'public.save_page(uuid, text, text, text, uuid, text, jsonb, boolean, integer)', 'execute')
    and not has_function_privilege('anon', 'public.save_page(uuid, text, text, text, uuid, text, jsonb, boolean, integer)', 'execute')
    and has_function_privilege('authenticated', 'public.save_clip(uuid, uuid, text, text, text, text, text)', 'execute')
    and not has_function_privilege('anon', 'public.save_clip(uuid, uuid, text, text, text, text, text)', 'execute'),
  'signed-in students can run save_page and save_clip and signed-out visitors cannot'
);
select ok(
  not (select prosecdef from pg_proc where oid = 'public.save_page(uuid, text, text, text, uuid, text, jsonb, boolean, integer)'::regprocedure)
    and not (select prosecdef from pg_proc where oid = 'public.save_clip(uuid, uuid, text, text, text, text, text)'::regprocedure)
    and (select proconfig @> array['search_path=""'] from pg_proc where oid = 'public.save_page(uuid, text, text, text, uuid, text, jsonb, boolean, integer)'::regprocedure)
    and (select proconfig @> array['search_path=""'] from pg_proc where oid = 'public.save_clip(uuid, uuid, text, text, text, text, text)'::regprocedure),
  'save_page and save_clip are security invoker with an empty search_path, so row-level security decides every row'
);
select ok(
  not has_function_privilege('authenticated', 'public.pages_guard()', 'execute')
    and not has_function_privilege('authenticated', 'public.notebooks_guard()', 'execute')
    and not has_function_privilege('authenticated', 'public.clips_guard()', 'execute'),
  'nobody on the website can call the guard functions'
);
select ok(
  not has_column_privilege('authenticated', 'public.pages', 'user_id', 'UPDATE')
    and not has_column_privilege('authenticated', 'public.notebooks', 'user_id', 'UPDATE')
    and not has_table_privilege('authenticated', 'public.clips', 'UPDATE'),
  'a student can never change whose a row is, and a saved clip is never changed'
);

-- ---- Signed out.
set local role anon;
set local "request.jwt.claims" to '{"role": "anon"}';
set local "request.jwt.claim.sub" to '';
select throws_ok($$ select id from public.notebooks $$, '42501', null, 'a signed-out visitor cannot read notebooks');
select throws_ok($$ select id from public.pages $$, '42501', null, 'a signed-out visitor cannot read pages');
select throws_ok($$ select id from public.clips $$, '42501', null, 'a signed-out visitor cannot read clips');
select throws_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a1', 'course', 'fundamentals', 'Fundamentals', null, 'x', '{"type": "doc"}', false) $$,
  '42501', null, 'a signed-out visitor cannot run save_page'
);

set local role authenticated;
set local "request.jwt.claims" to '{"role": "authenticated"}';
set local "request.jwt.claim.sub" to '';
select throws_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a1', 'course', 'fundamentals', 'Fundamentals', null, 'x', '{"type": "doc"}', false) $$,
  '28000', 'sign in to save your notes', 'with no one signed in save_page refuses, with a plain message'
);

-- ---- Student one saves pages.
select pg_temp.as_student(1);
select lives_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a1', 'course', 'fundamentals', 'Fundamentals', null, 'Vital signs',
                             '{"type": "doc", "content": [{"type": "paragraph"}]}', false) $$,
  'a student saves a new page'
);
select results_eq(
  $$ select n.kind, n.course_id, n.title from public.notebooks n $$,
  $$ values ('course', 'fundamentals', 'Fundamentals') $$, 'its course notebook is made on first use'
);
select lives_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a1', 'course', 'fundamentals', 'Fundamentals', null, 'Vital signs 2',
                             '{"type": "doc", "content": [{"type": "heading"}]}', false, 1) $$,
  'saving it again changes it'
);
select results_eq(
  $$ select title, doc -> 'content' -> 0 ->> 'type', trashed_at is null, (select count(*)::int from public.notebooks) from public.pages $$,
  $$ values ('Vital signs 2', 'heading', true, 1) $$, 'one page, changed, in the same one notebook'
);
select lives_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a2', 'course', 'fundamentals', 'Fundamentals',
                             '00000000-0000-4000-8000-0000000000a1', 'Blood pressure', '{"type": "doc"}', false) $$,
  'a page can go under a top-level page'
);
select throws_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a3', 'course', 'fundamentals', 'Fundamentals',
                             '00000000-0000-4000-8000-0000000000a2', 'Too deep', '{"type": "doc"}', false) $$,
  '23514', 'a page can only go one level under another', 'a page cannot go under a child page'
);
select lives_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a3', 'course', 'fundamentals', 'Fundamentals', null, 'Other', '{"type": "doc"}', false) $$,
  'another top-level page'
);
select throws_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a1', 'course', 'fundamentals', 'Fundamentals',
                             '00000000-0000-4000-8000-0000000000a3', 'Vital signs 2', '{"type": "doc"}', false, 2) $$,
  '23514', 'a page can only go one level under another', 'a page that has child pages cannot go under another page'
);
select throws_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a4', 'course', 'fundamentals', 'Fundamentals',
                             '00000000-0000-4000-8000-0000000000ff', 'Lost', '{"type": "doc"}', false) $$,
  '22023', 'that page was not found', 'a parent page that does not exist is refused'
);
-- Moving the top-level page to Med-surg I takes its child page along, and the child page follows its parent even if it
-- names another notebook.
select lives_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a1', 'course', 'med-surg-1', 'Med-surg I', null, 'Vital signs 2', '{"type": "doc"}', false, 2) $$,
  'a page moves to another course notebook'
);
select results_eq(
  $$ select p.id::text, n.course_id from public.pages p join public.notebooks n on n.id = p.notebook_id
     where p.id in ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a2') order by p.id $$,
  $$ values ('00000000-0000-4000-8000-0000000000a1', 'med-surg-1'), ('00000000-0000-4000-8000-0000000000a2', 'med-surg-1') $$,
  'its child page comes with it'
);
select lives_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a2', 'course', 'fundamentals', 'Fundamentals',
                             '00000000-0000-4000-8000-0000000000a1', 'Blood pressure', '{"type": "doc"}', false) $$,
  'a child page saved with an older notebook still saves'
);
select results_eq(
  $$ select n.course_id from public.pages p join public.notebooks n on n.id = p.notebook_id where p.id = '00000000-0000-4000-8000-0000000000a2' $$,
  $$ values ('med-surg-1') $$, 'and stays in its parent''s notebook'
);
select lives_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a5', 'lab', null, 'Saved from anatomy lab', null, 'Heart', '{"type": "doc"}', false) $$,
  'a page in the anatomy lab notebook'
);
select results_eq(
  $$ select kind, course_id, title from public.notebooks order by kind, course_id $$,
  $$ values ('course', 'fundamentals', 'Fundamentals'), ('course', 'med-surg-1', 'Med-surg I'), ('lab', null, 'Saved from anatomy lab') $$,
  'one notebook per course and one lab notebook, each made once'
);
select throws_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a6', 'custom', null, 'Mine', null, 'x', '{"type": "doc"}', false) $$,
  '22023', 'that notebook was not found', 'save_page does not make custom notebooks'
);
select throws_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a6', 'course', null, 'Mine', null, 'x', '{"type": "doc"}', false) $$,
  '22023', 'that notebook was not found', 'a course notebook needs its course'
);
select throws_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a6', 'course', 'Not A Slug', 'X', null, 'x', '{"type": "doc"}', false) $$,
  '23514', null, 'a course id that is not a plain slug is refused'
);

-- The Trash.
select lives_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a3', 'course', 'fundamentals', 'Fundamentals', null, 'Other', '{"type": "doc"}', true, 1) $$,
  'a page goes to the Trash'
);
select isnt_empty($$ select 1 from public.pages where id = '00000000-0000-4000-8000-0000000000a3' and trashed_at is not null $$, 'it is marked as in the Trash');
select lives_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a3', 'course', 'fundamentals', 'Fundamentals', null, 'Other', '{"type": "doc"}', false, 2) $$,
  'and comes back'
);
select isnt_empty($$ select 1 from public.pages where id = '00000000-0000-4000-8000-0000000000a3' and trashed_at is null $$, 'it is out of the Trash');

-- ---- A save from an older copy never writes over a newer one. Page a8 is at revision 1, then 2.
select results_eq(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a8', 'course', 'fundamentals', 'Fundamentals', null, 'Pulse', '{"type": "doc", "n": 1}', false, null) $$,
  $$ values (1) $$, 'a new page is at revision 1'
);
select results_eq(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a8', 'course', 'fundamentals', 'Fundamentals', null, 'Pulse', '{"type": "doc", "n": 2}', false, 1) $$,
  $$ values (2) $$, 'a save from the stored revision answers with the next one'
);
select results_eq(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a8', 'course', 'fundamentals', 'Fundamentals', null, 'Pulse', '{"n": 2, "type": "doc"}', false, 1) $$,
  $$ values (2) $$, 'the same save sent again after a lost answer is already saved, not a conflict'
);
select throws_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a8', 'course', 'fundamentals', 'Fundamentals', null, 'Pulse', '{"type": "doc", "n": 3}', false, 1) $$,
  'NB409', 'this page was changed somewhere else', 'different text from an older revision is refused'
);
select throws_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a8', 'course', 'fundamentals', 'Fundamentals', null, 'Renamed', '{"type": "doc", "n": 2}', false, 1) $$,
  'NB409', null, 'so is a different title'
);
select throws_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a8', 'course', 'fundamentals', 'Fundamentals', null, 'Pulse', '{"type": "doc", "n": 2}', true, 1) $$,
  'NB409', null, 'or sending it to the Trash'
);
select throws_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a8', 'course', 'nursing-math', 'Nursing math', null, 'Pulse', '{"type": "doc", "n": 2}', false, 1) $$,
  'NB409', null, 'or moving it to another notebook'
);
select throws_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a8', 'course', 'fundamentals', 'Fundamentals', null, 'Pulse', '{"type": "doc", "n": 3}', false) $$,
  'NB409', null, 'a save that names no revision cannot replace a page that is there'
);
select throws_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a9', 'course', 'fundamentals', 'Fundamentals', null, 'Gone', '{"type": "doc"}', false, 3) $$,
  'NB409', null, 'a page deleted somewhere else does not come back under its id'
);
select results_eq(
  $$ select p.title, p.doc ->> 'n', p.trashed_at is null, p.revision, (select count(*)::int from public.notebooks where course_id = 'nursing-math')
     from public.pages p where p.id = '00000000-0000-4000-8000-0000000000a8' $$,
  $$ values ('Pulse', '2', true, 2, 0) $$, 'the refused saves changed nothing'
);
select throws_ok(
  $$ update public.pages set revision = 9 where id = '00000000-0000-4000-8000-0000000000a8' $$,
  '42501', null, 'a student cannot set a revision'
);
select results_eq(
  $$ with changed as (update public.pages set title = 'Pulse rate' where id = '00000000-0000-4000-8000-0000000000a8' returning revision) select revision from changed $$,
  $$ values (3) $$, 'any other change to a page moves its revision on too'
);
-- A page under a1 followed it to Med-surg I above. That move is its parent's, so its own next save is not refused.
select results_eq(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a2', 'course', 'med-surg-1', 'Med-surg I',
                             '00000000-0000-4000-8000-0000000000a1', 'Blood pressure 2', '{"type": "doc"}', false, 1) $$,
  $$ values (2) $$, 'a page moved along with its parent keeps its revision'
);
delete from public.pages where id = '00000000-0000-4000-8000-0000000000a8';

-- Sizes and shapes.
select throws_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a7', 'course', 'fundamentals', 'Fundamentals', null, 'Big',
                             jsonb_build_object('type', 'doc', 'text', repeat('x', 1048577)), false) $$,
  '23514', null, 'a page over 1 MB is refused'
);
select throws_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a7', 'course', 'fundamentals', 'Fundamentals', null, 'List', '[1, 2]', false) $$,
  '23514', null, 'a page that is not a JSON object is refused'
);
select throws_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a7', 'course', 'fundamentals', 'Fundamentals', null, repeat('t', 201), '{"type": "doc"}', false) $$,
  '23514', null, 'a title over 200 characters is refused'
);

-- Clips.
select results_eq(
  $$ select pg_typeof(public.save_clip('00000000-0000-4000-8000-00000000c0a1', '00000000-0000-4000-8000-0000000000a1', 'text', 'Heart rate is measured in beats per minute.',
                                       null, '/learn/study-skills/cards', 'Cards'))::text $$,
  $$ values ('uuid') $$, 'a text clip is saved and its id comes back'
);
select results_eq(
  $$ select public.save_clip('00000000-0000-4000-8000-00000000c0a1', '00000000-0000-4000-8000-0000000000a1', 'text',
                             'Heart rate is measured in beats per minute.', null, '/learn/study-skills/cards', 'Cards')::text $$,
  $$ values ('00000000-0000-4000-8000-00000000c0a1') $$, 'the same clip sent again (a lost answer) answers with its id'
);
select results_eq(
  $$ select count(*)::int from public.clips where id = '00000000-0000-4000-8000-00000000c0a1' $$,
  $$ values (1) $$, 'and is stored once'
);
select throws_ok(
  $$ select public.save_clip('00000000-0000-4000-8000-00000000c0a1', '00000000-0000-4000-8000-0000000000a5', 'text', 'x', null, '/learn', 'Learn') $$,
  '22023', 'that clip could not be saved', 'a clip id already used on another page is refused'
);
select throws_ok(
  $$ select public.save_clip(null, '00000000-0000-4000-8000-0000000000a1', 'text', 'x', null, '/learn', 'Learn') $$,
  '22023', 'that clip could not be saved', 'a clip needs its id'
);
select lives_ok(
  $$ select public.save_clip(gen_random_uuid(), '00000000-0000-4000-8000-0000000000a5', 'image', null, '/brand/v1/emblem-light-96.png', '/anatomy', 'Anatomy lab') $$,
  'a picture clip is saved as a path on this site'
);
select throws_ok(
  $$ select public.save_clip(gen_random_uuid(), '00000000-0000-4000-8000-0000000000a1', 'image', null, 'https://evil.example/x.png', '/learn', 'Learn') $$,
  '23514', null, 'a picture on another site is refused'
);
select throws_ok(
  $$ select public.save_clip(gen_random_uuid(), '00000000-0000-4000-8000-0000000000a1', 'image', null, '//evil.example/x.png', '/learn', 'Learn') $$,
  '23514', null, 'a protocol-relative picture address is refused'
);
select throws_ok(
  $$ select public.save_clip(gen_random_uuid(), '00000000-0000-4000-8000-0000000000a1', 'text', repeat('a', 5001), null, '/learn', 'Learn') $$,
  '23514', null, 'a text clip over 5,000 characters is refused'
);
select throws_ok(
  $$ select public.save_clip(gen_random_uuid(), '00000000-0000-4000-8000-0000000000a1', 'image', 'text too', '/a.png', '/learn', 'Learn') $$,
  '23514', null, 'a clip is either text or a picture, not both'
);
select throws_ok(
  $$ select public.save_clip(gen_random_uuid(), '00000000-0000-4000-8000-0000000000a1', 'text', 'x', null, 'https://evil.example/', 'Learn') $$,
  '23514', null, 'a source that is not a path on this site is refused'
);
select throws_ok(
  $$ select public.save_clip(gen_random_uuid(), '00000000-0000-4000-8000-0000000000a1', 'video', 'x', null, '/learn', 'Learn') $$,
  '22023', 'that clip could not be saved', 'a clip kind that is not on the list is refused'
);

-- ---- Student two sees and changes nothing of student one's.
select pg_temp.as_student(2);
select is_empty($$ select id from public.notebooks $$, 'another student sees none of their notebooks');
select is_empty($$ select id from public.pages $$, 'or their pages');
select is_empty($$ select id from public.clips $$, 'or their clips');
select throws_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000a1', 'course', 'fundamentals', 'Fundamentals', null, 'Taken', '{"type": "doc"}', false) $$,
  '42501', null, 'saving over another student''s page id is refused'
);
select throws_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000b1', 'course', 'fundamentals', 'Fundamentals',
                             '00000000-0000-4000-8000-0000000000a3', 'Under theirs', '{"type": "doc"}', false) $$,
  '22023', 'that page was not found', 'a page cannot go under another student''s page'
);
select throws_ok(
  $$ select public.save_clip(gen_random_uuid(), '00000000-0000-4000-8000-0000000000a1', 'text', 'mine now', null, '/learn', 'Learn') $$,
  '22023', 'that page was not found', 'a clip cannot go onto another student''s page'
);
select lives_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000b1', 'course', 'fundamentals', 'Fundamentals', null, 'Mine', '{"type": "doc"}', false) $$,
  'a second student saves their own page'
);
select throws_ok(
  $$ select public.save_clip('00000000-0000-4000-8000-00000000c0a1', '00000000-0000-4000-8000-0000000000b1', 'text', 'taken', null, '/learn', 'Learn') $$,
  '22023', 'that clip could not be saved', 'another student''s clip id is refused, with the same answer as any bad clip'
);
select throws_ok(
  $$ insert into public.notebooks (user_id, kind, course_id, title)
     values ('00000000-0000-4000-8000-000000000001', 'course', 'nursing-math', 'Theirs') $$,
  '42501', null, 'a student cannot make a notebook for someone else'
);
reset role;
create temporary table one_notebook as
  select id from public.notebooks where user_id = '00000000-0000-4000-8000-000000000001' and course_id = 'fundamentals';
grant select on one_notebook to authenticated;
set local role authenticated;
select throws_ok(
  $$ insert into public.pages (id, user_id, notebook_id, title, doc)
     select '00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-000000000002', id, 'x', '{"type": "doc"}' from one_notebook $$,
  '42501', null, 'a student cannot put a page into another student''s notebook'
);
select throws_ok(
  $$ insert into public.pages (id, user_id, notebook_id, title, doc)
     select '00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-000000000001', id, 'x', '{"type": "doc"}' from one_notebook $$,
  '42501', null, 'a student cannot write a page as someone else'
);
select results_eq(
  $$ with changed as (update public.pages set title = 'gotcha' where id = '00000000-0000-4000-8000-0000000000a1' returning 1)
     select count(*)::int from changed $$,
  $$ values (0) $$, 'a student cannot change another student''s page'
);
select results_eq(
  $$ with gone as (delete from public.pages where user_id = '00000000-0000-4000-8000-000000000001' returning 1)
     select count(*)::int from gone $$,
  $$ values (0) $$, 'a student cannot delete another student''s pages'
);
select results_eq(
  $$ with gone as (delete from public.clips returning 1) select count(*)::int from gone $$,
  $$ values (0) $$, 'or their clips'
);
select throws_ok(
  $$ update public.pages set user_id = '00000000-0000-4000-8000-000000000001' where id = '00000000-0000-4000-8000-0000000000b1' $$,
  '42501', null, 'a student cannot hand their page to someone else'
);

reset role;
select results_eq(
  $$ select title from public.pages where id = '00000000-0000-4000-8000-0000000000a1' $$,
  $$ values ('Vital signs 2') $$, 'student one''s page is untouched'
);
select results_eq(
  $$ select count(*)::int from public.clips where user_id = '00000000-0000-4000-8000-000000000001' $$,
  $$ values (2) $$, 'and so are their clips'
);

-- ---- Student one can delete their own rows (export and delete work from the same rows).
select pg_temp.as_student(1);
set local role authenticated;
select results_eq(
  $$ with gone as (delete from public.pages where id = '00000000-0000-4000-8000-0000000000a3' returning 1) select count(*)::int from gone $$,
  $$ values (1) $$, 'a student deletes their own page'
);
select results_eq(
  $$ select count(*)::int from public.pages $$, $$ values (3) $$, 'and still has the rest'
);

-- ---- The caps.
reset role;
-- Student three: 50 notebooks.
insert into public.notebooks (user_id, kind, title)
  select '00000000-0000-4000-8000-000000000003', 'custom', 'Notebook ' || n from generate_series(1, 50) n;
select pg_temp.as_student(3);
set local role authenticated;
select throws_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000c1', 'course', 'fundamentals', 'Fundamentals', null, 'x', '{"type": "doc"}', false) $$,
  '54000', 'no more than 50 notebooks', 'the 51st notebook is refused'
);
reset role;
-- Student four: 2,000 pages (the guard is off while the rows are made, only to keep the test quick).
insert into public.notebooks (id, user_id, kind, course_id, title)
  values ('00000000-0000-4000-8000-0000000000d0', '00000000-0000-4000-8000-000000000004', 'course', 'fundamentals', 'Fundamentals');
alter table public.pages disable trigger pages_guard;
insert into public.pages (id, user_id, notebook_id, title, doc)
  select gen_random_uuid(), '00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-0000000000d0', 'p' || n, '{"type": "doc"}'
  from generate_series(1, 2000) n;
alter table public.pages enable trigger pages_guard;
select pg_temp.as_student(4);
set local role authenticated;
select throws_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000000d1', 'course', 'fundamentals', 'Fundamentals', null, 'x', '{"type": "doc"}', false) $$,
  '54000', 'no more than 2000 pages', 'the 2,001st page is refused'
);
select lives_ok(
  $$ select public.save_page(p.id, 'course', 'fundamentals', 'Fundamentals', null, 'changed', '{"type": "doc", "content": []}', false, 1)
     from (select id from public.pages limit 1) p $$,
  'a page the student already has can still be changed at the cap'
);
reset role;
-- Student five: 25 MB of page text in all, made of text that does not compress.
insert into public.notebooks (id, user_id, kind, course_id, title)
  values ('00000000-0000-4000-8000-0000000000e0', '00000000-0000-4000-8000-000000000005', 'course', 'fundamentals', 'Fundamentals');
create temporary table filler as
  select n, jsonb_build_object('type', 'doc', 'text',
           (select string_agg(replace(encode(extensions.gen_random_bytes(768), 'base64'), E'\n', ''), '') from generate_series(1, 930) g)) as doc
  from generate_series(1, 28) n;
grant select on filler to authenticated;
select pg_temp.as_student(5);
set local role authenticated;
select lives_ok(
  $$ select count(public.save_page(('00000000-0000-4000-8000-0000000e' || lpad(n::text, 4, '0'))::uuid, 'course', 'fundamentals', 'Fundamentals',
                                   null, 'big', doc, false))
     from filler where n <= 27 $$,
  'large pages save up to 25 MB in all'
);
select throws_ok(
  $$ select public.save_page('00000000-0000-4000-8000-0000000e0028', 'course', 'fundamentals', 'Fundamentals', null, 'one more', doc, false)
     from filler where n = 28 $$,
  '54000', 'the notebook is full (25 MB of pages)', 'a page past 25 MB in all is refused'
);
reset role;
-- Student one: 20,000 clips.
alter table public.clips disable trigger clips_guard;
insert into public.clips (user_id, page_id, kind, text_content, source_path, source_title)
  select '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000a1', 'text', 'c' || n, '/learn', 'Learn'
  from generate_series(1, 19998) n;
alter table public.clips enable trigger clips_guard;
select pg_temp.as_student(1);
set local role authenticated;
select throws_ok(
  $$ select public.save_clip(gen_random_uuid(), '00000000-0000-4000-8000-0000000000a1', 'text', 'one more', null, '/learn', 'Learn') $$,
  '54000', 'no more than 20000 saved clips', 'the 20,001st clip is refused'
);
select results_eq(
  $$ select public.save_clip('00000000-0000-4000-8000-00000000c0a1', '00000000-0000-4000-8000-0000000000a1', 'text',
                             'Heart rate is measured in beats per minute.', null, '/learn/study-skills/cards', 'Cards')::text $$,
  $$ values ('00000000-0000-4000-8000-00000000c0a1') $$, 'a clip sent again at the cap is not a new clip'
);

-- ---- Deleting an account removes all of it (delete_my_account deletes auth.users; see delete_my_account_test.sql).
reset role;
delete from auth.users where id = '00000000-0000-4000-8000-000000000001';
select results_eq(
  $$ select (select count(*) from public.notebooks where user_id = '00000000-0000-4000-8000-000000000001')::int,
            (select count(*) from public.pages where user_id = '00000000-0000-4000-8000-000000000001')::int,
            (select count(*) from public.clips where user_id = '00000000-0000-4000-8000-000000000001')::int $$,
  $$ values (0, 0, 0) $$, 'deleting the account removes its notebooks, pages and clips'
);
select results_eq(
  $$ select count(*)::int from public.pages where user_id = '00000000-0000-4000-8000-000000000002' $$,
  $$ values (1) $$, 'and leaves another student''s'
);

select * from finish();
rollback;
