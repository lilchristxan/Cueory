-- "Flag or comment" page address and device details (task-flag/dialog-context, 20261205090000_flag_page_context.sql):
-- submit_flag_with_context stores them through submit_flag's own checks and limits and refuses anything else;
-- my_flag_details shows a student only their own; admin_flag_details answers only an admin signed in with two-factor;
-- the table stays closed to every website role. Run by `supabase test db` on a throwaway local database; the accounts
-- and rows below exist only inside this test.
begin;
create extension if not exists pgtap with schema extensions;
select plan(51);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-4000-8000-0000000000d1', 'admin@example.com', now()),
  ('00000000-0000-4000-8000-0000000000d2', 'one@example.com', now()),
  ('00000000-0000-4000-8000-0000000000d3', 'two@example.com', now());
insert into public.admins (user_id) values ('00000000-0000-4000-8000-0000000000d1');
-- The owner has verified MFA. These are fake test-only factor IDs and have no usable secret.
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at) values
  ('00000000-0000-4000-8000-0000000000d4', '00000000-0000-4000-8000-0000000000d1',
   'fake verified admin', 'totp', 'verified', now(), now());

-- ---- Who may do what.
select ok(
  has_function_privilege('authenticated', 'public.submit_flag_with_context(text, uuid, uuid, text, text, text, jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.submit_flag_with_context(text, uuid, uuid, text, text, text, jsonb)', 'execute'),
  'signed-in students can run submit_flag_with_context and signed-out visitors cannot'
);
select ok(
  has_function_privilege('authenticated', 'public.my_flag_details()', 'execute')
    and not has_function_privilege('anon', 'public.my_flag_details()', 'execute'),
  'signed-in students can run my_flag_details and signed-out visitors cannot'
);
select ok(
  has_function_privilege('authenticated', 'public.admin_flag_details(uuid[])', 'execute')
    and not has_function_privilege('anon', 'public.admin_flag_details(uuid[])', 'execute'),
  'only signed-in accounts can run admin_flag_details (the admin check is inside)'
);
select ok(
  (select bool_and(prosecdef and proconfig @> array['search_path=""'])
   from pg_proc where oid in ('public.submit_flag_with_context(text, uuid, uuid, text, text, text, jsonb)'::regprocedure,
                              'public.my_flag_details()'::regprocedure, 'public.admin_flag_details(uuid[])'::regprocedure)),
  'all three are security definer with an empty search_path'
);
select table_privs_are('public', 'flags', 'anon', array[]::text[], 'flags stay closed to visitors');
select table_privs_are('public', 'flags', 'authenticated', array[]::text[], 'flags stay closed to signed-in accounts');

-- ---- Signed out.
set local role anon;
set local "request.jwt.claims" to '{"role": "anon"}';
set local "request.jwt.claim.sub" to '';
select throws_ok(
  $$ select public.submit_flag_with_context('/p', null, null, 'typo', 'x', null, null) $$, '42501', null,
  'a signed-out visitor cannot send a report with details'
);
select throws_ok($$ select * from public.my_flag_details() $$, '42501', null, 'a signed-out visitor cannot run my_flag_details');
select throws_ok($$ select * from public.admin_flag_details(array[gen_random_uuid()]) $$, '42501', null, 'a signed-out visitor cannot run admin_flag_details');

-- ---- Student one.
set local role authenticated;
set local "request.jwt.claims" to '{"sub": "00000000-0000-4000-8000-0000000000d2", "role": "authenticated", "aal": "aal1"}';
set local "request.jwt.claim.sub" to '00000000-0000-4000-8000-0000000000d2';

select lives_ok(
  $$ select public.submit_flag_with_context('/learn/study-skills', null, null, 'typo', 'a typo',
       'https://cueory.app/learn/study-skills#top',
       '{"app": "abc123def456", "sent_at": "2026-12-01T02:22:05-07:00", "browser": "Chrome 139", "os": "Windows NT 10.0",
         "device": "phone", "viewport": "390x844", "screen": "390x844", "dpr": 3, "theme": "light (device)",
         "reduced_motion": false, "root_font_px": 16, "language": "en-US", "online": true, "signed_in": true}'::jsonb) $$,
  'a student can send a report with its page address (its own page, with a #anchor) and all the listed details'
);
select lives_ok(
  $$ select public.submit_flag_with_context('/privacy', null, null, 'other', 'no details', null, null) $$,
  'a report may come without them (an older page)'
);
select results_eq(
  $$ select pg_typeof(public.submit_flag_with_context('/p', null, null, 'typo', null, null, null))::text $$,
  $$ values ('uuid') $$, 'it answers with the report''s id, like submit_flag'
);

-- Everything submit_flag refuses is still refused, before anything is written.
select throws_ok(
  $$ select public.submit_flag_with_context('/p', null, null, 'rude', 'x', null, null) $$, '22023', null,
  'a reason that is not on the list is still refused'
);

-- Refused details.
select throws_ok(
  $$ select public.submit_flag_with_context('/p', null, null, 'typo', 'x', 'https://cueory.app/p?code=abc', null) $$,
  '22023', 'the page address could not be read', 'a query string in the page address is refused'
);
select throws_ok(
  $$ select public.submit_flag_with_context('/p', null, null, 'typo', 'x', 'https://cueory.app/p#access_token=abc', null) $$,
  '22023', 'the page address could not be read', 'a sign-in fragment in the page address is refused'
);
select throws_ok(
  $$ select public.submit_flag_with_context('/p', null, null, 'typo', 'x', 'javascript:alert(1)', null) $$,
  '22023', 'the page address could not be read', 'a page address that is not http or https is refused'
);
select throws_ok(
  $$ select public.submit_flag_with_context('/p', null, null, 'typo', 'x', 'https://cueory.app/a=b', null) $$,
  '22023', 'the page address could not be read', 'an "=" in the path is refused'
);
select throws_ok(
  $$ select public.submit_flag_with_context('/p', null, null, 'typo', 'x', 'https://cueory.app/' || repeat('a', 400), null) $$,
  '22023', 'the page address could not be read', 'an address over 400 characters is refused'
);
select throws_ok(
  $$ select public.submit_flag_with_context('/p', null, null, 'typo', 'x', 'https://cueory.app/other', null) $$,
  '22023', 'the page address does not match the page', 'an address whose path is not the report''s own page is refused'
);
select throws_ok(
  $$ select public.submit_flag_with_context('/p', null, null, 'typo', 'x', 'https://elsewhere.example/other/page#top', null) $$,
  '22023', 'the page address does not match the page', 'another site''s page is refused'
);
select throws_ok(
  $$ select public.submit_flag_with_context('/p', null, null, 'typo', 'x', null, jsonb_build_object('app', 'a' || chr(133) || 'b')) $$,
  '22023', 'the device details could not be read', 'a C1 control character (U+0085) in a value is refused'
);
select throws_ok(
  $$ select public.submit_flag_with_context('/p', null, null, 'typo', 'x', null, '{"email": "a@example.com"}'::jsonb) $$,
  '22023', 'the device details could not be read', 'a key that is not on the list is refused'
);
select throws_ok(
  $$ select public.submit_flag_with_context('/p', null, null, 'typo', 'x', null, '{"app": {"nested": "no"}}'::jsonb) $$,
  '22023', 'the device details could not be read', 'a nested value is refused'
);
select throws_ok(
  $$ select public.submit_flag_with_context('/p', null, null, 'typo', 'x', null, '{"app": ["no"]}'::jsonb) $$,
  '22023', 'the device details could not be read', 'an array value is refused'
);
select throws_ok(
  $$ select public.submit_flag_with_context('/p', null, null, 'typo', 'x', null, '{"app": null}'::jsonb) $$,
  '22023', 'the device details could not be read', 'a null value is refused'
);
select throws_ok(
  $$ select public.submit_flag_with_context('/p', null, null, 'typo', 'x', null, '[1]'::jsonb) $$,
  '22023', 'the device details could not be read', 'details that are not an object are refused'
);
select throws_ok(
  $$ select public.submit_flag_with_context('/p', null, null, 'typo', 'x', null, jsonb_build_object('app', repeat('a', 81))) $$,
  '22023', 'the device details could not be read', 'a value over 80 characters is refused'
);
select throws_ok(
  $$ select public.submit_flag_with_context('/p', null, null, 'typo', 'x', null, jsonb_build_object('app', E'a\nb')) $$,
  '22023', 'the device details could not be read', 'a control character in a value is refused'
);
select throws_ok(
  $$ select public.submit_flag_with_context('/p', null, null, 'typo', 'x', null,
       (select jsonb_object_agg(k, repeat('a', 80)) from unnest(array['app', 'sent_at', 'browser', 'os', 'device', 'viewport', 'screen',
         'dpr', 'theme', 'reduced_motion', 'root_font_px', 'language', 'online', 'signed_in']) as k)) $$,
  '22023', 'the device details could not be read', 'details over 1,200 characters in all are refused'
);

-- What was stored (read as the owner): the three accepted reports, and nothing from the refused ones.
reset role;
select results_eq(
  $$ select count(*)::int from public.flags where user_id = '00000000-0000-4000-8000-0000000000d2' $$,
  $$ values (3) $$, 'refused reports wrote nothing: three accepted'
);
select results_eq(
  $$ select page_url, context ->> 'viewport', context ->> 'device', context -> 'dpr', context -> 'online'
     from public.flags where page = '/learn/study-skills' $$,
  $$ values ('https://cueory.app/learn/study-skills#top', '390x844', 'phone', '3'::jsonb, 'true'::jsonb) $$,
  'the page address and details are stored as sent, on the report submit_flag wrote'
);
select results_eq(
  $$ select page_url is null and context is null from public.flags where page = '/privacy' $$,
  $$ values (true) $$, 'a report without details keeps both columns empty'
);
-- The table itself holds the shape too, even for a writer that skips the function.
select throws_ok(
  $$ update public.flags set context = '{"ip": "203.0.113.5"}'::jsonb where page = '/privacy' $$, '23514', null,
  'the table refuses a key that is not on the list'
);
select throws_ok(
  $$ update public.flags set page_url = 'https://cueory.app/p?x=1' where page = '/privacy' $$, '23514', null,
  'the table refuses a page address with a query string'
);
select throws_ok(
  $$ update public.flags set page_url = 'https://cueory.app/zzz' where page = '/privacy' $$, '23514', null,
  'the table refuses an address whose path is not the report''s own page'
);
select throws_ok(
  $$ update public.flags set context = '{"app": {"n": 1}}'::jsonb where page = '/privacy' $$, '23514', null,
  'the table refuses a nested value'
);
select throws_ok(
  $$ update public.flags set context = jsonb_build_object('app', 'a' || chr(133) || 'b') where page = '/privacy' $$, '23514', null,
  'the table refuses a control character in a value'
);
select throws_ok(
  $$ update public.flags set context = jsonb_build_object('app', repeat('a', 81)) where page = '/privacy' $$, '23514', null,
  'the table refuses a value over 80 characters'
);
-- No website role can write the table at all: see the two table_privs_are checks near the top (anon and authenticated hold no privilege).
set local role authenticated;
set local "request.jwt.claims" to '{"sub": "00000000-0000-4000-8000-0000000000d2", "role": "authenticated", "aal": "aal1"}';
set local "request.jwt.claim.sub" to '00000000-0000-4000-8000-0000000000d2';

select results_eq(
  $$ select count(*)::int from public.my_flag_details() $$, $$ values (3) $$, 'a student sees the details of their own three reports'
);
select throws_ok($$ select page_url from public.flags $$, '42501', null, 'a student cannot read flags directly');

-- Rate limit: submit_flag's hourly limit (5) counts these reports (three so far, two more allowed).
select lives_ok($$ select public.submit_flag_with_context('/p', null, null, 'typo', null, null, null) $$, 'the fourth report in the hour is accepted');
select lives_ok($$ select public.submit_flag_with_context('/p', null, null, 'typo', null, null, null) $$, 'the fifth report in the hour is accepted');
select throws_ok(
  $$ select public.submit_flag_with_context('/p', null, null, 'typo', null, null, null) $$,
  '54000', 'that is a lot of reports; please try again later', 'the sixth is refused by the same limit as submit_flag'
);

-- ---- Student two sees only their own, and none of student one's.
set local "request.jwt.claims" to '{"sub": "00000000-0000-4000-8000-0000000000d3", "role": "authenticated", "aal": "aal1"}';
set local "request.jwt.claim.sub" to '00000000-0000-4000-8000-0000000000d3';
select is_empty($$ select * from public.my_flag_details() $$, 'a second student sees none of the first student''s details');
select throws_ok(
  $$ select * from public.admin_flag_details(array[gen_random_uuid()]) $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'a student cannot run admin_flag_details'
);

-- ---- The admin: refused without two-factor, allowed with it.
set local "request.jwt.claims" to '{"sub": "00000000-0000-4000-8000-0000000000d1", "role": "authenticated", "aal": "aal1"}';
set local "request.jwt.claim.sub" to '00000000-0000-4000-8000-0000000000d1';
select throws_ok(
  $$ select * from public.admin_flag_details(array[gen_random_uuid()]) $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'the admin at aal1 is refused'
);
set local "request.jwt.claims" to '{"sub": "00000000-0000-4000-8000-0000000000d1", "role": "authenticated", "aal": "aal2"}';
select throws_ok($$ select * from public.admin_flag_details('{}'::uuid[]) $$, '22023', null, 'the admin must ask for at least one report');
select results_eq(
  $$ select count(*)::int, count(page_url)::int, count(*) filter (where context ->> 'viewport' = '390x844')::int
     from public.admin_flag_details((select array_agg(id) from public.admin_list_flags('open'))) $$,
  $$ values (5, 1, 1) $$, 'the admin at aal2 gets the page address and details of the reports the inbox lists'
);
select throws_ok(
  $$ select * from public.admin_flag_details(array(select gen_random_uuid() from generate_series(1, 201))) $$, '22023', null,
  'the admin may ask for at most 200 reports'
);

-- Deleting the account deletes the reports, page address and details included (flags.user_id cascades from auth.users).
reset role;
delete from auth.users where id = '00000000-0000-4000-8000-0000000000d2';
select results_eq(
  $$ select count(*)::int from public.flags where user_id = '00000000-0000-4000-8000-0000000000d2' $$,
  $$ values (0) $$, 'deleting the account removes the student''s reports'
);
select is_empty(
  $$ select 1 from public.flags where page_url = 'https://cueory.app/learn/study-skills#top' or context ->> 'viewport' = '390x844' $$,
  'and with them the stored page address and device details'
);

select * from finish();
rollback;
