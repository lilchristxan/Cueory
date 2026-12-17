-- Owner-only CRM statistics and sponsor kit: grants and row-level security on crm.traffic_dim_daily, the admin gate on
-- all six read functions (anon, non-admin, admin without two-factor, admin without a verified factor, admin allowed),
-- argument validation, the traffic ingest function, small-bucket folding, sponsor-kit suppression and privacy of the
-- output. Run by `supabase test db` on a throwaway local database.
begin;
create extension if not exists pgtap with schema extensions;
select plan(124);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000b1', 'stats-admin@example.com'),
  ('00000000-0000-4000-8000-0000000000b2', 'stats-student@example.com'),
  ('00000000-0000-4000-8000-0000000000b3', 'stats-admin-nofactor@example.com');

insert into public.admins (user_id) values
  ('00000000-0000-4000-8000-0000000000b1'),
  ('00000000-0000-4000-8000-0000000000b3');

-- Synthetic test-only MFA factors. b3 is an admin with no verified factor.
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at) values
  ('00000000-0000-4000-8000-0000000000b4', '00000000-0000-4000-8000-0000000000b1', 'fake admin', 'totp', 'verified', now(), now()),
  ('00000000-0000-4000-8000-0000000000b5', '00000000-0000-4000-8000-0000000000b2', 'fake student', 'totp', 'verified', now(), now());

-- Study content: topic A and topic B, one item each (draft versions are enough for study events).
insert into public.concepts (id, slug, title, published) values
  ('00000000-0000-4000-8000-0000000000c1', 'stats-topic-a', 'Stats topic A', true),
  ('00000000-0000-4000-8000-0000000000c2', 'stats-topic-b', 'Stats topic B', true);
insert into public.items (id, concept_id, type) values
  ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000c1', 'single'),
  ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-0000000000c2', 'single');
insert into public.item_versions (id, item_id, version, stem, status) values
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', 1, 'sample stem a', 'draft'),
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000d2', 1, 'sample stem b', 'draft');

-- Stage 1: only two learners (the student and the admin), well under the floor of 10.
insert into public.study_events (user_id, item_id, item_version_id, kind, ms_on_item, at, created_at) values
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000e1', 'answered', 1000, now() - interval '1 hour', now()),
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000e1', 'answered', 1000, now() - interval '2 hours', now());

insert into crm.metric_daily (day, metric, value, source)
  select ((now() at time zone 'UTC')::date) - g, 'visits', 100, 'cloudflare' from generate_series(0, 59) g;
insert into crm.metric_daily (day, metric, value, source)
  select ((now() at time zone 'UTC')::date) - g, 'pageviews', 300, 'cloudflare' from generate_series(0, 59) g;
insert into crm.metric_daily (day, metric, value, source)
  select ((now() at time zone 'UTC')::date) - g, 'launch_signups_total', 100 - g, 'kit' from generate_series(0, 59) g;

-- ---- 1. Schema, grants, row-level security, function metadata.
select ok((select relrowsecurity from pg_class where oid = 'crm.traffic_dim_daily'::regclass), 'crm.traffic_dim_daily has RLS enabled');
select table_privs_are('crm', 'traffic_dim_daily', 'anon', array[]::text[], 'anon has no grants on crm.traffic_dim_daily');
select table_privs_are('crm', 'traffic_dim_daily', 'authenticated', array[]::text[], 'authenticated has no grants on crm.traffic_dim_daily');
select table_privs_are('crm', 'traffic_dim_daily', 'service_role', array[]::text[], 'service_role has no direct grants on crm.traffic_dim_daily');
select results_eq(
  $$ select count(*)::int from pg_policies
     where schemaname = 'crm' and tablename = 'traffic_dim_daily' and permissive = 'RESTRICTIVE' and cmd = 'ALL'
       and roles @> array['anon', 'authenticated']::name[] and cardinality(roles) = 2
       and qual = 'false' and with_check = 'false' $$,
  $$ values (1) $$,
  'crm.traffic_dim_daily has an explicit restrictive deny-all policy for anon and authenticated'
);

select ok(
  (select count(*) from pg_proc where oid in (
     'public.crm_stats_overview(integer)'::regprocedure,
     'public.crm_stats_audience(integer)'::regprocedure,
     'public.crm_stats_engagement(integer, text)'::regprocedure,
     'public.crm_stats_traffic(integer)'::regprocedure,
     'public.crm_stats_messages()'::regprocedure,
     'public.crm_sponsor_kit(integer)'::regprocedure)
   and prosecdef and coalesce(proconfig @> array['search_path=""'], false)
   and position('public.is_admin()' in prosrc) > 0) = 6,
  'all six stats functions are security definer, pin an empty search_path and call public.is_admin()'
);
select ok(
  (select count(*) from pg_proc where oid = 'public.crm_ingest_traffic_dim(date, text, text, bigint, bigint)'::regprocedure
     and prosecdef and coalesce(proconfig @> array['search_path=""'], false)) = 1,
  'crm_ingest_traffic_dim is security definer with an empty search_path'
);

select ok(
  has_function_privilege('authenticated', 'public.crm_stats_overview(integer)', 'execute')
    and has_function_privilege('authenticated', 'public.crm_stats_audience(integer)', 'execute')
    and has_function_privilege('authenticated', 'public.crm_stats_engagement(integer, text)', 'execute')
    and has_function_privilege('authenticated', 'public.crm_stats_traffic(integer)', 'execute')
    and has_function_privilege('authenticated', 'public.crm_stats_messages()', 'execute')
    and has_function_privilege('authenticated', 'public.crm_sponsor_kit(integer)', 'execute'),
  'authenticated may execute the six stats functions (they self-check admin)'
);
select ok(
  not (has_function_privilege('anon', 'public.crm_stats_overview(integer)', 'execute')
    or has_function_privilege('anon', 'public.crm_stats_audience(integer)', 'execute')
    or has_function_privilege('anon', 'public.crm_stats_engagement(integer, text)', 'execute')
    or has_function_privilege('anon', 'public.crm_stats_traffic(integer)', 'execute')
    or has_function_privilege('anon', 'public.crm_stats_messages()', 'execute')
    or has_function_privilege('anon', 'public.crm_sponsor_kit(integer)', 'execute')),
  'anon may execute none of the stats functions'
);
select ok(
  not (has_function_privilege('service_role', 'public.crm_stats_overview(integer)', 'execute')
    or has_function_privilege('service_role', 'public.crm_stats_audience(integer)', 'execute')
    or has_function_privilege('service_role', 'public.crm_stats_engagement(integer, text)', 'execute')
    or has_function_privilege('service_role', 'public.crm_stats_traffic(integer)', 'execute')
    or has_function_privilege('service_role', 'public.crm_stats_messages()', 'execute')
    or has_function_privilege('service_role', 'public.crm_sponsor_kit(integer)', 'execute')),
  'service_role may execute none of the stats functions'
);
select ok(
  has_function_privilege('service_role', 'public.crm_ingest_traffic_dim(date, text, text, bigint, bigint)', 'execute')
    and not has_function_privilege('anon', 'public.crm_ingest_traffic_dim(date, text, text, bigint, bigint)', 'execute')
    and not has_function_privilege('authenticated', 'public.crm_ingest_traffic_dim(date, text, text, bigint, bigint)', 'execute'),
  'crm_ingest_traffic_dim is executable by service_role only'
);
select ok(
  not exists (
    select 1
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    cross join (values ('anon'), ('authenticated'), ('service_role')) as r (role)
    where n.nspname = 'crm' and has_function_privilege(r.role, p.oid, 'execute')
  ),
  'no function in schema crm (including every stats helper) is executable by anon, authenticated or service_role'
);

-- ---- 2. Helpers: trend rules and small-bucket folding (run as the database owner).
select is(crm.trend(110, 100, 30) ->> 'direction', 'up', 'trend: +10 percent is up');
select is((crm.trend(110, 100, 30) ->> 'pct')::numeric, 10.0, 'trend: +10 percent reads 10.0');
select is(crm.trend(103, 100, 30) ->> 'direction', 'flat', 'trend: +3 percent is flat');
select is(crm.trend(80, 100, 30) ->> 'direction', 'down', 'trend: -20 percent is down');
select is(crm.trend(5, 0, 30) ->> 'direction', 'up', 'trend: from none to some is up');
select is(crm.trend(5, 0, 30) -> 'pct', 'null'::jsonb, 'trend: from none to some has no percentage');
select is(crm.trend(0, 0, 7) ->> 'direction', 'flat', 'trend: none to none is flat');
select is(crm.trend(5, 10, 7) ->> 'compared_to', 'previous 7 days', 'trend: names its comparison window');

select is(
  crm.bucket_list('[{"key":"a","label":"A","value":12},{"key":"b","label":"B","value":3},{"key":"c","label":"C","value":9}]'::jsonb, 'visits'),
  '{"total":24,"counts":"visits","folded":2,"buckets":[{"key":"a","label":"A","value":12,"share":50.0},{"key":"__other","label":"Other","value":12,"share":50.0}]}'::jsonb,
  'folding: buckets under 10 are folded into Other'
);
select is(
  crm.bucket_list('[{"key":"a","label":"A","value":12},{"key":"b","label":"B","value":3}]'::jsonb, 'learners'),
  '{"total":15,"counts":"learners","folded":2,"buckets":[{"key":"__other","label":"Other","value":15,"share":100.0}]}'::jsonb,
  'folding: an Other under 10 absorbs the smallest named bucket so one small group never stands alone'
);
select is(
  (select count(*)::int from jsonb_array_elements(
     crm.bucket_list('[{"key":"a","label":"A","value":15},{"key":"b","label":"B","value":11},{"key":"c","label":"C","value":2},{"key":"d","label":"D","value":9},{"key":"e","label":"E","value":1}]'::jsonb, 'visits') -> 'buckets')),
  3,
  'folding: two named buckets plus Other when Other reaches the floor'
);
select is(
  (select min((b ->> 'value')::int) from jsonb_array_elements(
     crm.bucket_list('[{"key":"a","label":"A","value":15},{"key":"b","label":"B","value":11},{"key":"c","label":"C","value":2},{"key":"d","label":"D","value":9},{"key":"e","label":"E","value":1}]'::jsonb, 'visits') -> 'buckets') b),
  11,
  'folding: no bucket in the result is under 10'
);
select is(
  crm.bucket_list('[]'::jsonb, 'visits'),
  '{"total":0,"counts":"visits","folded":0,"buckets":[]}'::jsonb,
  'folding: an empty list stays empty'
);
select is(
  (select count(*)::int from jsonb_array_elements(
     crm.bucket_list('[{"key":"a","label":"A","value":50},{"key":"(other)","label":"x","value":40}]'::jsonb, 'visits') -> 'buckets')),
  2,
  'folding: the pull''s (other) row is shown only as Other'
);
select is(
  (select count(*)::int from jsonb_array_elements(
     crm.bucket_list(
       (select jsonb_agg(jsonb_build_object('key', 'k' || g, 'label', 'K' || g, 'value', 100 - g)) from generate_series(1, 15) g),
       'visits') -> 'buckets')),
  11,
  'folding: at most 10 named buckets plus Other'
);
select is((crm.metric('x', 'X', 5, 'count', 'm', 'derived', 5, 4, 7, false, 3) ->> 'suppressed')::boolean, true, 'metric: under 10 people is suppressed');
select is(crm.metric('x', 'X', 5, 'count', 'm', 'derived', 5, 4, 7, false, 3) -> 'value', 'null'::jsonb, 'metric: a suppressed value is null');
select is((crm.metric('x', 'X', 5, 'count', 'm', 'derived', 5, 4, 7, false, 30) ->> 'suppressed')::boolean, false, 'metric: 30 people is not suppressed');

-- ---- 3. Traffic ingest function (service_role only) and its input checks.
set local role service_role;
set local "request.jwt.claims" to '{"role": "service_role"}';

select lives_ok(
  $$ select public.crm_ingest_traffic_dim((now() at time zone 'UTC')::date, 'path', '/play/sample', 40, 120) $$,
  'service_role can ingest a page row'
);
select lives_ok(
  $$ select public.crm_ingest_traffic_dim((now() at time zone 'UTC')::date, 'path', '/play/sample', 50, 150) $$,
  'ingesting the same page and day again updates it'
);
select throws_ok(
  $$ select public.crm_ingest_traffic_dim((now() at time zone 'UTC')::date, 'path', '/reset-password?token=abc', 1, 1) $$,
  '22023', null, 'a path with a query string is refused'
);
select throws_ok(
  $$ select public.crm_ingest_traffic_dim((now() at time zone 'UTC')::date, 'path', '/page#frag', 1, 1) $$,
  '22023', null, 'a path with a fragment is refused'
);
select throws_ok(
  $$ select public.crm_ingest_traffic_dim((now() at time zone 'UTC')::date, 'path', 'https://example.com/x', 1, 1) $$,
  '22023', null, 'a full address instead of a path is refused'
);
select throws_ok(
  $$ select public.crm_ingest_traffic_dim((now() at time zone 'UTC')::date, 'country', 'United States', 1, 1) $$,
  '22023', null, 'a country must be a two-character code'
);
select throws_ok(
  $$ select public.crm_ingest_traffic_dim((now() at time zone 'UTC')::date, 'visitor', 'x', 1, 1) $$,
  '22023', null, 'an unknown dimension is refused'
);
select throws_ok(
  $$ select public.crm_ingest_traffic_dim((now() at time zone 'UTC')::date, 'device', 'mobile', -1, 1) $$,
  '22023', null, 'a negative count is refused'
);
select throws_ok(
  $$ select public.crm_ingest_traffic_dim(((now() at time zone 'UTC')::date) - 5000, 'device', 'mobile', 1, 1) $$,
  '22023', null, 'a day far in the past is refused'
);
select lives_ok(
  $$ select public.crm_ingest_traffic_dim((now() at time zone 'UTC')::date, 'referer', '(direct)', 10, 10) $$,
  'service_role can ingest the (direct) referrer'
);
select throws_ok(
  $$ select count(*) from crm.traffic_dim_daily $$, '42501', null,
  'service_role cannot read crm.traffic_dim_daily directly'
);
select throws_ok(
  $$ select public.crm_stats_traffic(30) $$, '42501', null,
  'service_role cannot call crm_stats_traffic'
);

-- ---- 4. Anonymous.
set local role anon;
set local "request.jwt.claims" to '{"role": "anon"}';

select throws_ok($$ select public.crm_stats_overview(30) $$, '42501', null, 'anon cannot call crm_stats_overview');
select throws_ok($$ select public.crm_stats_audience(30) $$, '42501', null, 'anon cannot call crm_stats_audience');
select throws_ok($$ select public.crm_stats_engagement(30, 'UTC') $$, '42501', null, 'anon cannot call crm_stats_engagement');
select throws_ok($$ select public.crm_stats_traffic(30) $$, '42501', null, 'anon cannot call crm_stats_traffic');
select throws_ok($$ select public.crm_stats_messages() $$, '42501', null, 'anon cannot call crm_stats_messages');
select throws_ok($$ select public.crm_sponsor_kit(30) $$, '42501', null, 'anon cannot call crm_sponsor_kit');
select throws_ok($$ select count(*) from crm.traffic_dim_daily $$, '42501', null, 'anon cannot read crm.traffic_dim_daily');
select throws_ok(
  $$ select public.crm_ingest_traffic_dim((now() at time zone 'UTC')::date, 'device', 'mobile', 1, 1) $$, '42501', null,
  'anon cannot call crm_ingest_traffic_dim'
);
select throws_ok($$ select crm.sponsor_kit(30) $$, '42501', null, 'anon cannot call the crm.sponsor_kit helper');

-- ---- 5. Non-admin student, with and without two-factor.
set local role authenticated;
set local "request.jwt.claims" to '{"sub": "00000000-0000-4000-8000-0000000000b2", "role": "authenticated", "aal": "aal1"}';

select throws_ok($$ select public.crm_stats_overview(30) $$, '42501', 'only the site owner, signed in with two-factor, can do this', 'non-admin aal1 cannot call crm_stats_overview');
select throws_ok($$ select public.crm_stats_audience(30) $$, '42501', 'only the site owner, signed in with two-factor, can do this', 'non-admin aal1 cannot call crm_stats_audience');
select throws_ok($$ select public.crm_stats_engagement(30, 'UTC') $$, '42501', 'only the site owner, signed in with two-factor, can do this', 'non-admin aal1 cannot call crm_stats_engagement');
select throws_ok($$ select public.crm_stats_traffic(30) $$, '42501', 'only the site owner, signed in with two-factor, can do this', 'non-admin aal1 cannot call crm_stats_traffic');
select throws_ok($$ select public.crm_stats_messages() $$, '42501', 'only the site owner, signed in with two-factor, can do this', 'non-admin aal1 cannot call crm_stats_messages');
select throws_ok($$ select public.crm_sponsor_kit(30) $$, '42501', 'only the site owner, signed in with two-factor, can do this', 'non-admin aal1 cannot call crm_sponsor_kit');
select throws_ok($$ select count(*) from crm.traffic_dim_daily $$, '42501', null, 'non-admin cannot read crm.traffic_dim_daily');
select throws_ok(
  $$ select public.crm_ingest_traffic_dim((now() at time zone 'UTC')::date, 'device', 'mobile', 1, 1) $$, '42501', null,
  'non-admin cannot call crm_ingest_traffic_dim'
);

set local "request.jwt.claims" to '{"sub": "00000000-0000-4000-8000-0000000000b2", "role": "authenticated", "aal": "aal2"}';

select throws_ok($$ select public.crm_stats_overview(0) $$, '42501', 'only the site owner, signed in with two-factor, can do this', 'non-admin aal2 is refused before validating crm_stats_overview args');
select throws_ok($$ select public.crm_stats_audience(0) $$, '42501', 'only the site owner, signed in with two-factor, can do this', 'non-admin aal2 cannot call crm_stats_audience');
select throws_ok($$ select public.crm_stats_engagement(0, 'x') $$, '42501', 'only the site owner, signed in with two-factor, can do this', 'non-admin aal2 cannot call crm_stats_engagement');
select throws_ok($$ select public.crm_stats_traffic(0) $$, '42501', 'only the site owner, signed in with two-factor, can do this', 'non-admin aal2 cannot call crm_stats_traffic');
select throws_ok($$ select public.crm_stats_messages() $$, '42501', 'only the site owner, signed in with two-factor, can do this', 'non-admin aal2 cannot call crm_stats_messages');
select throws_ok($$ select public.crm_sponsor_kit(0) $$, '42501', 'only the site owner, signed in with two-factor, can do this', 'non-admin aal2 cannot call crm_sponsor_kit');

-- ---- 6. Admin without two-factor (aal1), and admin whose factor is gone.
set local "request.jwt.claims" to '{"sub": "00000000-0000-4000-8000-0000000000b1", "role": "authenticated", "aal": "aal1"}';

select throws_ok($$ select public.crm_stats_overview(30) $$, '42501', 'only the site owner, signed in with two-factor, can do this', 'admin without two-factor cannot call crm_stats_overview');
select throws_ok($$ select public.crm_stats_audience(30) $$, '42501', 'only the site owner, signed in with two-factor, can do this', 'admin without two-factor cannot call crm_stats_audience');
select throws_ok($$ select public.crm_stats_engagement(30, 'UTC') $$, '42501', 'only the site owner, signed in with two-factor, can do this', 'admin without two-factor cannot call crm_stats_engagement');
select throws_ok($$ select public.crm_stats_traffic(30) $$, '42501', 'only the site owner, signed in with two-factor, can do this', 'admin without two-factor cannot call crm_stats_traffic');
select throws_ok($$ select public.crm_stats_messages() $$, '42501', 'only the site owner, signed in with two-factor, can do this', 'admin without two-factor cannot call crm_stats_messages');
select throws_ok($$ select public.crm_sponsor_kit(30) $$, '42501', 'only the site owner, signed in with two-factor, can do this', 'admin without two-factor cannot call crm_sponsor_kit');

set local "request.jwt.claims" to '{"sub": "00000000-0000-4000-8000-0000000000b3", "role": "authenticated", "aal": "aal2"}';

select throws_ok($$ select public.crm_stats_overview(30) $$, '42501', 'only the site owner, signed in with two-factor, can do this', 'admin with a stale aal2 and no verified factor cannot call crm_stats_overview');
select throws_ok($$ select public.crm_sponsor_kit(30) $$, '42501', 'only the site owner, signed in with two-factor, can do this', 'admin with a stale aal2 and no verified factor cannot call crm_sponsor_kit');

-- ---- 7. Admin with two-factor: allowed, validated, private (stage 1: two learners, under the floor).
set local "request.jwt.claims" to '{"sub": "00000000-0000-4000-8000-0000000000b1", "role": "authenticated", "aal": "aal2"}';

select lives_ok($$ select public.crm_stats_overview(30) $$, 'admin can call crm_stats_overview(30)');
select lives_ok($$ select public.crm_stats_overview(90) $$, 'admin can call crm_stats_overview(90)');
select lives_ok($$ select public.crm_stats_audience(30) $$, 'admin can call crm_stats_audience');
select lives_ok($$ select public.crm_stats_engagement(30, 'America/Phoenix') $$, 'admin can call crm_stats_engagement');
select lives_ok($$ select public.crm_stats_traffic(30) $$, 'admin can call crm_stats_traffic');
select lives_ok($$ select public.crm_stats_messages() $$, 'admin can call crm_stats_messages');
select lives_ok($$ select public.crm_sponsor_kit(30) $$, 'admin can call crm_sponsor_kit(30)');
select lives_ok($$ select public.crm_sponsor_kit(90) $$, 'admin can call crm_sponsor_kit(90)');

select throws_ok($$ select public.crm_stats_overview(45) $$, '22023', 'days must be 30 or 90', 'crm_stats_overview refuses 45 days');
select throws_ok($$ select public.crm_stats_overview(null) $$, '22023', 'days must be 30 or 90', 'crm_stats_overview refuses null days');
select throws_ok($$ select public.crm_stats_audience(6) $$, '22023', null, 'crm_stats_audience refuses 6 days');
select throws_ok($$ select public.crm_stats_audience(366) $$, '22023', null, 'crm_stats_audience refuses 366 days');
select throws_ok($$ select public.crm_stats_engagement(181, 'UTC') $$, '22023', null, 'crm_stats_engagement refuses 181 days');
select throws_ok($$ select public.crm_stats_engagement(30, 'Not/AZone') $$, '22023', 'unknown time zone', 'crm_stats_engagement refuses an unknown time zone');
select throws_ok($$ select public.crm_stats_engagement(30, null) $$, '22023', 'unknown time zone', 'crm_stats_engagement refuses a null time zone');
select throws_ok($$ select public.crm_stats_traffic(0) $$, '22023', null, 'crm_stats_traffic refuses 0 days');
select throws_ok($$ select public.crm_stats_traffic(366) $$, '22023', null, 'crm_stats_traffic refuses 366 days');
select throws_ok($$ select public.crm_sponsor_kit(60) $$, '22023', 'days must be 30 or 90', 'crm_sponsor_kit refuses 60 days');

select is(
  (select array_agg(k order by k) from jsonb_object_keys(public.crm_sponsor_kit(30)) k),
  array['audience', 'content_areas', 'data_quality', 'definitions', 'devices', 'floor', 'generated_at', 'geography',
        'inventory', 'learners', 'not_captured', 'period', 'privacy', 'traffic']::text[],
  'the sponsor kit has exactly the contract keys'
);
select is(
  (select array_agg(k order by k) from jsonb_object_keys(public.crm_stats_overview(30)) k),
  array['data_quality', 'floor', 'generated_at', 'headline', 'money_this_month', 'period', 'series']::text[],
  'the overview has exactly the contract keys'
);
select is(jsonb_array_length(public.crm_stats_overview(30) -> 'series' -> 'visits'), 30, 'the 30-day overview series has 30 points');
select is(jsonb_array_length(public.crm_stats_overview(90) -> 'series' -> 'visits'), 90, 'the 90-day overview series has 90 points');
select is(
  (public.crm_sponsor_kit(30) -> 'traffic' -> 'visits' ->> 'value')::bigint, 3000::bigint,
  'sponsor kit visits are the sum of the last 30 daily values'
);
select is(
  public.crm_sponsor_kit(30) -> 'traffic' -> 'visits' -> 'trend' ->> 'direction', 'flat',
  'sponsor kit visits trend is flat when the two windows match'
);
select is(
  (public.crm_sponsor_kit(30) -> 'traffic' -> 'unique_visitors' ->> 'available')::boolean, false,
  'the sponsor kit says plainly that unique visitors are unavailable'
);
select ok(
  position('Cloudflare checks where the HTTP referer does not match the hostname' in public.crm_sponsor_kit(30) ->> 'definitions') > 0,
  'the sponsor kit quotes Cloudflare''s definition of a visit'
);

-- Stage 1 suppression: two learners and three accounts are under the floor.
select is(
  (public.crm_sponsor_kit(30) -> 'learners' -> 'active_learners' ->> 'suppressed')::boolean, true,
  'with under 10 learners the sponsor kit withholds active learners'
);
select is(public.crm_sponsor_kit(30) -> 'learners' -> 'active_learners' -> 'value', 'null'::jsonb, 'a withheld learner figure has a null value');
select is(
  (public.crm_sponsor_kit(30) -> 'audience' -> 'accounts_total' ->> 'suppressed')::boolean, true,
  'with under 10 accounts the sponsor kit withholds the account total'
);
select is(public.crm_sponsor_kit(30) -> 'data_quality' -> 'learners_in_window', 'null'::jsonb, 'the sample size is hidden while under 10 learners');
select is(
  (public.crm_sponsor_kit(30) -> 'content_areas' -> 'study_modules' ->> 'folded')::int, 0,
  'no study modules means nothing to fold'
);
select is(
  public.crm_stats_engagement(30) -> 'patterns', 'null'::jsonb,
  'time-of-day and weekday patterns are withheld while under 10 learners'
);

-- OS labels may contain ordinary spaces, but control characters still fail at the RPC boundary.
set local role service_role;
set local "request.jwt.claims" to '{"role": "service_role"}';
select lives_ok(
  $$ select public.crm_ingest_traffic_dim((now() at time zone 'UTC')::date, 'os', 'Mac OS X', 1, 1) $$,
  'the traffic ingest RPC accepts and stores an operating-system label containing spaces'
);
select throws_ok(
  $$ select public.crm_ingest_traffic_dim((now() at time zone 'UTC')::date, 'os', 'Mac' || chr(9) || 'OS', 1, 1) $$,
  '22023', 'invalid dimension value', 'the traffic ingest RPC still rejects control characters'
);
reset role;
select is(
  (select count(*)::int from crm.traffic_dim_daily
   where day = (now() at time zone 'UTC')::date and kind = 'os' and dim = 'Mac OS X'),
  1,
  'the accepted operating-system label is persisted unchanged'
);

-- Stage 2 (as the database owner): twelve more learners on topic A and three on topic B.
reset role;
insert into auth.users (id, email)
  select ('00000000-0000-4000-8000-00000000f0' || lpad(g::text, 2, '0'))::uuid, 'stats-learner-' || g || '@example.com'
  from generate_series(1, 15) g;
insert into public.study_events (user_id, item_id, item_version_id, kind, ms_on_item, at, created_at)
  select ('00000000-0000-4000-8000-00000000f0' || lpad(g::text, 2, '0'))::uuid,
         case when g <= 12 then '00000000-0000-4000-8000-0000000000d1'::uuid else '00000000-0000-4000-8000-0000000000d2'::uuid end,
         case when g <= 12 then '00000000-0000-4000-8000-0000000000e1'::uuid else '00000000-0000-4000-8000-0000000000e2'::uuid end,
         'answered', 1000, now() - (d || ' days')::interval - (g || ' minutes')::interval, now()
  from generate_series(1, 15) g cross join generate_series(0, 3) d;
insert into crm.traffic_dim_daily (day, kind, dim, visits, pageviews)
  select ((now() at time zone 'UTC')::date) - g, k.kind, k.dim, k.n, k.n * 3
  from generate_series(0, 9) g
  cross join (values ('country', 'US', 80), ('path', '/', 40), ('path', '/play/stats-game', 30),
                     ('path', '/learn/sample', 20)) as k (kind, dim, n);
-- GB and CA: 6 visits each over the window, so each is under the floor and together (12) they make a valid Other.
insert into crm.traffic_dim_daily (day, kind, dim, visits, pageviews)
  select ((now() at time zone 'UTC')::date) - g, 'country', c.dim, 3, 9
  from generate_series(0, 1) g cross join (values ('GB'), ('CA')) as c (dim);
insert into public.flags (user_id, page, reason, status, handled_at, created_at) values
  ('00000000-0000-4000-8000-0000000000b2', '/learn/sample', 'typo', 'open', null, now() - interval '3 days'),
  ('00000000-0000-4000-8000-0000000000b2', '/learn/sample', 'confusing', 'handled', now(), now() - interval '5 days');

set local role authenticated;
set local "request.jwt.claims" to '{"sub": "00000000-0000-4000-8000-0000000000b1", "role": "authenticated", "aal": "aal2"}';

select is(
  (public.crm_sponsor_kit(30) -> 'learners' -> 'active_learners' ->> 'suppressed')::boolean, false,
  'with 17 learners the sponsor kit shows active learners'
);
select is((public.crm_sponsor_kit(30) -> 'learners' -> 'active_learners' ->> 'value')::int, 17, 'active learners counts each learner once');
select is(
  (public.crm_sponsor_kit(30) -> 'data_quality' -> 'learners_in_window')::int, 17,
  'the sample size is shown once it reaches 10'
);
select is(
  (select array_agg(b ->> 'key' order by ord)
   from jsonb_array_elements(public.crm_sponsor_kit(30) -> 'geography' -> 'buckets') with ordinality as x (b, ord)),
  array['US', '__other']::text[],
  'countries under 10 visits (GB, CA) are folded into Other'
);
select is(
  (public.crm_sponsor_kit(30) -> 'geography' ->> 'folded')::int, 2,
  'the geography list says two buckets were folded'
);
select is(
  (select array_agg(b ->> 'key' order by ord)
   from jsonb_array_elements(public.crm_stats_engagement(30) -> 'content_areas' -> 'topics' -> 'buckets') with ordinality as x (b, ord)),
  array['__other']::text[],
  'topics: topic B (3 learners) is folded and Other absorbs topic A rather than showing a small group alone'
);
select ok(
  (select bool_and((g ->> 'page_views')::bigint >= 10) and count(*) > 0
   from jsonb_array_elements(public.crm_sponsor_kit(30) -> 'inventory' -> 'groups') g),
  'every inventory group has at least 10 page views'
);
select is(
  (public.crm_sponsor_kit(30) -> 'inventory' -> 'game_page_views_per_day' ->> 'estimated')::boolean, true,
  'game page views per day are labelled as an estimate'
);
select isnt(public.crm_stats_engagement(30) -> 'patterns', 'null'::jsonb, 'weekday and time patterns appear once 10 learners are behind them');
select is(jsonb_array_length(public.crm_stats_engagement(30) -> 'patterns' -> 'by_weekday'), 7, 'the weekday pattern has seven days');
select is(jsonb_array_length(public.crm_stats_engagement(30) -> 'patterns' -> 'by_time_block'), 6, 'the time pattern has six four-hour blocks');

select is((public.crm_stats_messages() -> 'flags' ->> 'open')::int, 1, 'messages summary counts one open flag');
select is((public.crm_stats_messages() -> 'flags' ->> 'handled')::int, 1, 'messages summary counts one handled flag');
select is((public.crm_stats_messages() -> 'flags' ->> 'oldest_open_age_days')::int, 3, 'messages summary gives the age of the oldest open flag');
select is(public.crm_stats_messages() -> 'links' ->> 'flags_inbox', '/admin/flags', 'messages summary links to the existing flag inbox');

-- Privacy of every answer: no email, no account id, no address-like text.
select ok(
  not exists (
    select 1
    from unnest(array[
      public.crm_stats_overview(30)::text, public.crm_stats_audience(30)::text, public.crm_stats_engagement(30)::text,
      public.crm_stats_traffic(30)::text, public.crm_stats_messages()::text, public.crm_sponsor_kit(30)::text
    ]) as j (doc)
    where doc ~* 'example\.com' or doc ~* '@[a-z0-9-]+\.' or doc ~* '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
       or doc ~ '[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}'
  ),
  'no stats answer contains an email, an account id or an IP address'
);

select * from finish();
rollback;
