-- Owner-only CRM schema, RLS, grants, admin/service_role RPC gates, currency isolation, inbox audit, cursor paging,
-- and append-only audit retention tests. Run by `supabase test db` on a throwaway local database.
begin;
create extension if not exists pgtap with schema extensions;
select plan(153);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'crm-admin@example.com'),
  ('00000000-0000-4000-8000-0000000000a2', 'crm-student@example.com'),
  ('00000000-0000-4000-8000-0000000000a3', 'crm-other@example.com');

insert into public.admins (user_id) values ('00000000-0000-4000-8000-0000000000a1');

-- Synthetic test-only MFA factors (no real secrets). Both admin and student have a verified factor so we can prove
-- a non-admin with aal2 is still refused.
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at) values
  ('00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-0000000000a1',
   'fake verified admin', 'totp', 'verified', now(), now()),
  ('00000000-0000-4000-8000-0000000000a5', '00000000-0000-4000-8000-0000000000a2',
   'fake verified student', 'totp', 'verified', now(), now());

-- Pre-seed one message so non-admin refusal on crm_set_message_status can be tested against a real id too.
insert into crm.messages (id, source, external_id, received_at, sender_label, subject, body) values
  ('00000000-0000-4000-8000-000000000c01', 'email', 'seed-msg-1', now() - interval '1 hour',
   'Sample Student', 'Sample question', 'How do I reset my study deck?');

-- ---- 1. Schema, RLS, grants, policies, and function security metadata (39 tests).
select ok(
  not has_schema_privilege('anon', 'crm', 'USAGE') and not has_schema_privilege('anon', 'crm', 'CREATE'),
  'anon has no privileges on schema crm'
);
select ok(
  not has_schema_privilege('authenticated', 'crm', 'USAGE')
    and not has_schema_privilege('authenticated', 'crm', 'CREATE'),
  'authenticated has no privileges on schema crm'
);
select ok(
  not has_schema_privilege('service_role', 'crm', 'USAGE')
    and not has_schema_privilege('service_role', 'crm', 'CREATE'),
  'service_role has no direct schema privileges on crm (uses crm_ingest_* RPCs)'
);

select ok((select relrowsecurity from pg_class where oid = 'crm.messages'::regclass), 'crm.messages has RLS enabled');
select ok((select relrowsecurity from pg_class where oid = 'crm.money_entries'::regclass), 'crm.money_entries has RLS enabled');
select ok((select relrowsecurity from pg_class where oid = 'crm.metric_daily'::regclass), 'crm.metric_daily has RLS enabled');
select ok((select relrowsecurity from pg_class where oid = 'crm.ingest_runs'::regclass), 'crm.ingest_runs has RLS enabled');
select ok((select relrowsecurity from pg_class where oid = 'crm.audit_log'::regclass), 'crm.audit_log has RLS enabled');

select table_privs_are('crm', 'messages', 'anon', array[]::text[], 'anon has no grants on crm.messages');
select table_privs_are('crm', 'messages', 'authenticated', array[]::text[], 'authenticated has no grants on crm.messages');
select table_privs_are('crm', 'messages', 'service_role', array[]::text[], 'service_role has no direct grants on crm.messages');
select table_privs_are('crm', 'money_entries', 'anon', array[]::text[], 'anon has no grants on crm.money_entries');
select table_privs_are('crm', 'money_entries', 'authenticated', array[]::text[], 'authenticated has no grants on crm.money_entries');
select table_privs_are('crm', 'money_entries', 'service_role', array[]::text[], 'service_role has no direct grants on crm.money_entries');
select table_privs_are('crm', 'metric_daily', 'anon', array[]::text[], 'anon has no grants on crm.metric_daily');
select table_privs_are('crm', 'metric_daily', 'authenticated', array[]::text[], 'authenticated has no grants on crm.metric_daily');
select table_privs_are('crm', 'metric_daily', 'service_role', array[]::text[], 'service_role has no direct grants on crm.metric_daily');
select table_privs_are('crm', 'ingest_runs', 'anon', array[]::text[], 'anon has no grants on crm.ingest_runs');
select table_privs_are('crm', 'ingest_runs', 'authenticated', array[]::text[], 'authenticated has no grants on crm.ingest_runs');
select table_privs_are('crm', 'ingest_runs', 'service_role', array[]::text[], 'service_role has no direct grants on crm.ingest_runs');
select table_privs_are('crm', 'audit_log', 'anon', array[]::text[], 'anon has no grants on crm.audit_log');
select table_privs_are('crm', 'audit_log', 'authenticated', array[]::text[], 'authenticated has no grants on crm.audit_log');
select table_privs_are('crm', 'audit_log', 'service_role', array[]::text[], 'service_role has no direct grants on crm.audit_log');

select results_eq(
  $$ select count(*)::int from pg_policies
     where schemaname = 'crm'
       and tablename = any (array['messages', 'money_entries', 'metric_daily', 'ingest_runs', 'audit_log'])
       and permissive = 'RESTRICTIVE' and cmd = 'ALL'
       and roles @> array['anon', 'authenticated']::name[] and cardinality(roles) = 2
       and qual = 'false' and with_check = 'false' $$,
  $$ values (5) $$,
  'every crm table has an explicit restrictive deny-all policy for anon and authenticated'
);

select ok(
  not exists (
    select 1
    from (values ('anon'), ('authenticated'), ('service_role')) as r (role)
    cross join (values ('crm.ingest_runs_id_seq'), ('crm.audit_log_id_seq')) as s (seq)
    cross join (values ('USAGE'), ('SELECT'), ('UPDATE')) as p (priv)
    where has_sequence_privilege(r.role, s.seq, p.priv)
  ),
  'crm identity sequences grant nothing to anon, authenticated, or service_role'
);

select ok(
  not exists (
    select 1 from pg_proc
    where oid in (
      'crm.audit_no_change()'::regprocedure,
      'crm.audit_no_truncate()'::regprocedure,
      'crm.prune_audit_log()'::regprocedure
    )
      and (
        not coalesce(proconfig @> array['search_path=""'], false)
        or has_function_privilege('anon', oid, 'execute')
        or has_function_privilege('authenticated', oid, 'execute')
        or has_function_privilege('service_role', oid, 'execute')
      )
  ),
  'internal crm trigger and prune functions pin empty search_path and revoke execute from anon/authenticated/service_role'
);

select ok(
  has_function_privilege('service_role', 'public.crm_ingest_money(text, bigint, text, text, date, text, text, text, text)', 'execute')
    and not has_function_privilege('anon', 'public.crm_ingest_money(text, bigint, text, text, date, text, text, text, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.crm_ingest_money(text, bigint, text, text, date, text, text, text, text)', 'execute'),
  'crm_ingest_money is executable by service_role only'
);
select ok(
  has_function_privilege('service_role', 'public.crm_ingest_message(text, text, text, text, text)', 'execute')
    and not has_function_privilege('anon', 'public.crm_ingest_message(text, text, text, text, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.crm_ingest_message(text, text, text, text, text)', 'execute'),
  'crm_ingest_message is executable by service_role only'
);
select ok(
  has_function_privilege('service_role', 'public.crm_ingest_metric(date, text, bigint, text, text)', 'execute')
    and not has_function_privilege('anon', 'public.crm_ingest_metric(date, text, bigint, text, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.crm_ingest_metric(date, text, bigint, text, text)', 'execute'),
  'crm_ingest_metric is executable by service_role only'
);
select ok(
  has_function_privilege('service_role', 'public.crm_ingest_log(text, boolean, integer, text)', 'execute')
    and not has_function_privilege('anon', 'public.crm_ingest_log(text, boolean, integer, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.crm_ingest_log(text, boolean, integer, text)', 'execute'),
  'crm_ingest_log is executable by service_role only'
);
select ok(
  not exists (
    select 1 from pg_proc
    where oid in (
      'public.crm_ingest_money(text, bigint, text, text, date, text, text, text, text)'::regprocedure,
      'public.crm_ingest_message(text, text, text, text, text)'::regprocedure,
      'public.crm_ingest_metric(date, text, bigint, text, text)'::regprocedure,
      'public.crm_ingest_log(text, boolean, integer, text)'::regprocedure
    )
      and not (prosecdef and coalesce(proconfig @> array['search_path=""'], false))
  ),
  'all four crm_ingest_* functions are security definer with empty search_path'
);

select ok(
  has_function_privilege('authenticated', 'public.crm_overview(integer)', 'execute')
    and not has_function_privilege('anon', 'public.crm_overview(integer)', 'execute')
    and not has_function_privilege('service_role', 'public.crm_overview(integer)', 'execute'),
  'crm_overview grants execute to authenticated only'
);
select ok(
  has_function_privilege('authenticated', 'public.crm_metric_series(text, integer, text)', 'execute')
    and not has_function_privilege('anon', 'public.crm_metric_series(text, integer, text)', 'execute')
    and not has_function_privilege('service_role', 'public.crm_metric_series(text, integer, text)', 'execute'),
  'crm_metric_series grants execute to authenticated only'
);
select ok(
  has_function_privilege('authenticated', 'public.crm_list_messages(text, integer)', 'execute')
    and not has_function_privilege('anon', 'public.crm_list_messages(text, integer)', 'execute')
    and not has_function_privilege('service_role', 'public.crm_list_messages(text, integer)', 'execute'),
  'crm_list_messages grants execute to authenticated only'
);
select ok(
  has_function_privilege('authenticated', 'public.crm_list_money(date, date, date, uuid, integer)', 'execute')
    and not has_function_privilege('anon', 'public.crm_list_money(date, date, date, uuid, integer)', 'execute')
    and not has_function_privilege('service_role', 'public.crm_list_money(date, date, date, uuid, integer)', 'execute'),
  'crm_list_money grants execute to authenticated only'
);
select ok(
  has_function_privilege('authenticated', 'public.crm_money_by_month(integer)', 'execute')
    and not has_function_privilege('anon', 'public.crm_money_by_month(integer)', 'execute')
    and not has_function_privilege('service_role', 'public.crm_money_by_month(integer)', 'execute'),
  'crm_money_by_month grants execute to authenticated only'
);
select ok(
  has_function_privilege('authenticated', 'public.crm_add_money(text, bigint, text, date, text)', 'execute')
    and not has_function_privilege('anon', 'public.crm_add_money(text, bigint, text, date, text)', 'execute')
    and not has_function_privilege('service_role', 'public.crm_add_money(text, bigint, text, date, text)', 'execute'),
  'crm_add_money grants execute to authenticated only'
);
select ok(
  has_function_privilege('authenticated', 'public.crm_set_message_status(uuid, text)', 'execute')
    and not has_function_privilege('anon', 'public.crm_set_message_status(uuid, text)', 'execute')
    and not has_function_privilege('service_role', 'public.crm_set_message_status(uuid, text)', 'execute'),
  'crm_set_message_status grants execute to authenticated only'
);
select ok(
  not exists (
    select 1 from pg_proc
    where oid in (
      'public.crm_overview(integer)'::regprocedure,
      'public.crm_metric_series(text, integer, text)'::regprocedure,
      'public.crm_list_messages(text, integer)'::regprocedure,
      'public.crm_list_money(date, date, date, uuid, integer)'::regprocedure,
      'public.crm_money_by_month(integer)'::regprocedure,
      'public.crm_add_money(text, bigint, text, date, text)'::regprocedure,
      'public.crm_set_message_status(uuid, text)'::regprocedure
    )
      and not (
        prosecdef
        and coalesce(proconfig @> array['search_path=""'], false)
        and position('public.is_admin()' in prosrc) > 0
      )
  ),
  'all seven admin crm functions are security definer with empty search_path and call public.is_admin()'
);

-- ---- 2. Anonymous (signed-out) user can read nothing and call none of the functions (21 tests).
set local role anon;
set local "request.jwt.claims" to '{"role": "anon"}';
set local "request.jwt.claim.sub" to '';

select throws_ok($$ select count(*) from crm.messages $$, '42501', null, 'anon cannot read crm.messages');
select throws_ok($$ select count(*) from crm.money_entries $$, '42501', null, 'anon cannot read crm.money_entries');
select throws_ok($$ select count(*) from crm.metric_daily $$, '42501', null, 'anon cannot read crm.metric_daily');
select throws_ok($$ select count(*) from crm.ingest_runs $$, '42501', null, 'anon cannot read crm.ingest_runs');
select throws_ok($$ select count(*) from crm.audit_log $$, '42501', null, 'anon cannot read crm.audit_log');
select throws_ok(
  $$ insert into crm.messages (source, body) values ('manual', 'hi') $$, '42501', null,
  'anon cannot insert into crm.messages'
);
select throws_ok(
  $$ update crm.messages set status = 'read' $$, '42501', null,
  'anon cannot update crm.messages'
);
select throws_ok(
  $$ insert into crm.money_entries (direction, amount_cents, category, occurred_on, source)
     values ('in', 100, 'supporter', current_date, 'manual') $$, '42501', null,
  'anon cannot insert into crm.money_entries'
);
select throws_ok($$ select crm.prune_audit_log() $$, '42501', null, 'anon cannot call crm.prune_audit_log');

select throws_ok($$ select public.crm_overview(30) $$, '42501', null, 'anon cannot call crm_overview');
select throws_ok($$ select * from public.crm_metric_series('visits', 30, '') $$, '42501', null, 'anon cannot call crm_metric_series');
select throws_ok($$ select * from public.crm_list_messages(null, 10) $$, '42501', null, 'anon cannot call crm_list_messages');
select throws_ok($$ select * from public.crm_list_money(current_date - 30, current_date) $$, '42501', null, 'anon cannot call crm_list_money');
select throws_ok($$ select * from public.crm_money_by_month(12) $$, '42501', null, 'anon cannot call crm_money_by_month');
select throws_ok(
  $$ select public.crm_add_money('out', 500, 'hosting', current_date, 'probe') $$, '42501', null,
  'anon cannot call crm_add_money'
);
select throws_ok(
  $$ select public.crm_set_message_status('00000000-0000-4000-8000-000000000c01', 'read') $$, '42501', null,
  'anon cannot call crm_set_message_status'
);

select throws_ok(
  $$ select public.crm_ingest_money('in', 500, 'USD', 'supporter', current_date, 'kofi', 'anon-1', null, null) $$,
  '42501', null, 'anon cannot call crm_ingest_money'
);
select throws_ok(
  $$ select public.crm_ingest_message('kofi', 'anon-msg-1', null, null, 'hello') $$,
  '42501', null, 'anon cannot call crm_ingest_message'
);
select throws_ok(
  $$ select public.crm_ingest_metric(current_date, 'visits', 10, 'cloudflare', '') $$,
  '42501', null, 'anon cannot call crm_ingest_metric'
);
select throws_ok(
  $$ select public.crm_ingest_log('kit', true, 1, null) $$,
  '42501', null, 'anon cannot call crm_ingest_log'
);
select throws_ok($$ select public.is_admin() $$, '42501', null, 'anon cannot call is_admin directly');

-- ---- 3. Non-admin authenticated user (aal1 and aal2) can read nothing and call none of the functions (31 tests).
set local role authenticated;
set local "request.jwt.claims" to '{"sub": "00000000-0000-4000-8000-0000000000a2", "role": "authenticated", "aal": "aal1"}';
set local "request.jwt.claim.sub" to '00000000-0000-4000-8000-0000000000a2';

select throws_ok($$ select count(*) from crm.messages $$, '42501', null, 'non-admin cannot read crm.messages');
select throws_ok($$ select count(*) from crm.money_entries $$, '42501', null, 'non-admin cannot read crm.money_entries');
select throws_ok($$ select count(*) from crm.metric_daily $$, '42501', null, 'non-admin cannot read crm.metric_daily');
select throws_ok($$ select count(*) from crm.ingest_runs $$, '42501', null, 'non-admin cannot read crm.ingest_runs');
select throws_ok($$ select count(*) from crm.audit_log $$, '42501', null, 'non-admin cannot read crm.audit_log');
select throws_ok(
  $$ insert into crm.audit_log (actor, action) values ('00000000-0000-4000-8000-0000000000a2', 'fake') $$,
  '42501', null, 'non-admin cannot insert into crm.audit_log'
);
select throws_ok(
  $$ update crm.messages set status = 'read' $$, '42501', null, 'non-admin cannot update crm.messages'
);
select throws_ok($$ select crm.prune_audit_log() $$, '42501', null, 'non-admin cannot call crm.prune_audit_log');

select throws_ok(
  $$ select public.crm_overview(30) $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'non-admin aal1 cannot call crm_overview'
);
select throws_ok(
  $$ select * from public.crm_metric_series('visits', 30, '') $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'non-admin aal1 cannot call crm_metric_series'
);
select throws_ok(
  $$ select * from public.crm_list_messages(null, 10) $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'non-admin aal1 cannot call crm_list_messages'
);
select throws_ok(
  $$ select * from public.crm_list_money(current_date - 30, current_date) $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'non-admin aal1 cannot call crm_list_money'
);
select throws_ok(
  $$ select * from public.crm_money_by_month(12) $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'non-admin aal1 cannot call crm_money_by_month'
);
select throws_ok(
  $$ select public.crm_add_money('out', 500, 'hosting', current_date, 'probe') $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'non-admin aal1 cannot call crm_add_money'
);
select throws_ok(
  $$ select public.crm_set_message_status('00000000-0000-4000-8000-000000000c01', 'read') $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'non-admin aal1 cannot call crm_set_message_status'
);

select throws_ok(
  $$ select public.crm_ingest_money('in', 500, 'USD', 'supporter', current_date, 'kofi', 'stu-1', null, null) $$,
  '42501', null, 'non-admin aal1 cannot call crm_ingest_money'
);
select throws_ok(
  $$ select public.crm_ingest_message('kofi', 'stu-msg-1', null, null, 'hello') $$,
  '42501', null, 'non-admin aal1 cannot call crm_ingest_message'
);
select throws_ok(
  $$ select public.crm_ingest_metric(current_date, 'visits', 10, 'cloudflare', '') $$,
  '42501', null, 'non-admin aal1 cannot call crm_ingest_metric'
);
select throws_ok(
  $$ select public.crm_ingest_log('kit', true, 1, null) $$,
  '42501', null, 'non-admin aal1 cannot call crm_ingest_log'
);

-- Same non-admin student WITH two-factor (aal2) must still be refused everywhere, before argument validation.
set local "request.jwt.claims" to '{"sub": "00000000-0000-4000-8000-0000000000a2", "role": "authenticated", "aal": "aal2"}';

select throws_ok(
  $$ select public.crm_overview(0) $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'non-admin aal2 is refused before validating crm_overview args'
);
select throws_ok(
  $$ select * from public.crm_metric_series('invalid', 0, '') $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'non-admin aal2 cannot call crm_metric_series'
);
select throws_ok(
  $$ select * from public.crm_list_messages(null, 10) $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'non-admin aal2 cannot call crm_list_messages'
);
select throws_ok(
  $$ select * from public.crm_list_money(null, null) $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'non-admin aal2 cannot call crm_list_money'
);
select throws_ok(
  $$ select * from public.crm_money_by_month(12) $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'non-admin aal2 cannot call crm_money_by_month'
);
select throws_ok(
  $$ select public.crm_add_money('out', 500, 'hosting', current_date, 'probe') $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'non-admin aal2 cannot call crm_add_money'
);
select throws_ok(
  $$ select public.crm_set_message_status('00000000-0000-4000-8000-0000000000ff', 'read') $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'non-admin aal2 is refused before message id is checked'
);
select throws_ok(
  $$ select public.crm_ingest_money('in', 500, 'USD', 'supporter', current_date, 'kofi', 'stu-2', null, null) $$,
  '42501', null, 'non-admin aal2 cannot call crm_ingest_money'
);
select throws_ok(
  $$ select public.crm_ingest_message('kofi', 'stu-msg-2', null, null, 'hello') $$,
  '42501', null, 'non-admin aal2 cannot call crm_ingest_message'
);
select throws_ok(
  $$ select public.crm_ingest_metric(current_date, 'visits', 10, 'cloudflare', '') $$,
  '42501', null, 'non-admin aal2 cannot call crm_ingest_metric'
);
select throws_ok(
  $$ select public.crm_ingest_log('kit', true, 1, null) $$,
  '42501', null, 'non-admin aal2 cannot call crm_ingest_log'
);
select throws_ok($$ select public.is_admin() $$, '42501', null, 'non-admin aal2 cannot call is_admin directly');

-- ---- 4. Admin without aal2 or without authenticated role claim is refused, and nothing changed (13 tests).
set local "request.jwt.claims" to '{"sub": "00000000-0000-4000-8000-0000000000a1", "role": "authenticated", "aal": "aal1"}';
set local "request.jwt.claim.sub" to '00000000-0000-4000-8000-0000000000a1';

select throws_ok(
  $$ select public.crm_overview(30) $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'admin at aal1 cannot call crm_overview'
);
select throws_ok(
  $$ select * from public.crm_metric_series('visits', 30, '') $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'admin at aal1 cannot call crm_metric_series'
);
select throws_ok(
  $$ select * from public.crm_list_messages(null, 10) $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'admin at aal1 cannot call crm_list_messages'
);
select throws_ok(
  $$ select * from public.crm_list_money(current_date - 30, current_date) $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'admin at aal1 cannot call crm_list_money'
);
select throws_ok(
  $$ select * from public.crm_money_by_month(12) $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'admin at aal1 cannot call crm_money_by_month'
);
select throws_ok(
  $$ select public.crm_add_money('out', 500, 'hosting', current_date, 'probe') $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'admin at aal1 cannot call crm_add_money'
);
select throws_ok(
  $$ select public.crm_set_message_status('00000000-0000-4000-8000-000000000c01', 'read') $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'admin at aal1 cannot call crm_set_message_status'
);

set local "request.jwt.claims" to '{"sub": "00000000-0000-4000-8000-0000000000a1", "role": "authenticated"}';
select throws_ok(
  $$ select public.crm_overview(30) $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'admin without aal claim is refused'
);

reset role;
set local "request.jwt.claims" to '{"sub": "00000000-0000-4000-8000-0000000000a1", "role": "anon", "aal": "aal2"}';
select throws_ok(
  $$ select public.crm_overview(30) $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'admin id + aal2 under anon role claim is refused'
);
set local "request.jwt.claims" to '{"sub": "00000000-0000-4000-8000-0000000000a1", "role": "service_role", "aal": "aal2"}';
select throws_ok(
  $$ select public.crm_overview(30) $$, '42501',
  'only the site owner, signed in with two-factor, can do this', 'admin id + aal2 under service_role claim is refused'
);

select is((select count(*)::int from crm.money_entries), 0, 'refused callers created no money entries');
select is((select count(*)::int from crm.audit_log), 0, 'refused callers created no audit rows');
select is(
  (select status from crm.messages where id = '00000000-0000-4000-8000-000000000c01'), 'new',
  'refused callers left message status untouched'
);

-- ---- 5. service_role ingestion works, deduplicates, requires external_id, and isolates currencies (25 tests).
set local role service_role;
set local "request.jwt.claims" to '{"role": "service_role"}';
set local "request.jwt.claim.sub" to '';

select throws_ok($$ select public.crm_overview(30) $$, '42501', null, 'service_role cannot call crm_overview');
select throws_ok($$ select count(*) from crm.audit_log $$, '42501', null, 'service_role cannot read crm.audit_log directly');

select lives_ok(
  $$ select public.crm_ingest_money('in', 1500, 'USD', 'supporter', current_date, 'kofi', 'kofi-tx-1', 'Sample Supporter', 'Thank you!') $$,
  'service_role can ingest a valid positive-cents USD Ko-fi gift'
);
select lives_ok(
  $$ select public.crm_ingest_money('in', 1500, 'USD', 'supporter', current_date, 'kofi', 'kofi-tx-1', 'Sample Supporter', 'Duplicate!') $$,
  'replaying the same Ko-fi transaction id succeeds idempotently'
);
select lives_ok(
  $$ select public.crm_ingest_money('in', 1000, 'EUR', 'supporter', current_date, 'kofi', 'kofi-tx-eur-1', 'Sample EU Supporter', 'Merci!') $$,
  'service_role can ingest a EUR gift in the same month'
);
select lives_ok(
  $$ select public.crm_ingest_money('out', 300, 'USD', 'domain', (date_trunc('month', current_date) - interval '1 day')::date, 'manual', null, null, 'Prior month renewal') $$,
  'service_role can ingest a prior-month USD expense'
);
select throws_ok(
  $$ select public.crm_ingest_money('in', 0, 'USD', 'supporter', current_date, 'kofi', 'kofi-tx-bad1', null, null) $$,
  '22023', 'amount_cents must be between 1 and 99999999', 'zero amount_cents is refused'
);
select throws_ok(
  $$ select public.crm_ingest_money('in', -100, 'USD', 'supporter', current_date, 'kofi', 'kofi-tx-bad2', null, null) $$,
  '22023', 'amount_cents must be between 1 and 99999999', 'negative amount_cents is refused'
);
select throws_ok(
  $$ select public.crm_ingest_money('sideways', 500, 'USD', 'supporter', current_date, 'kofi', 'kofi-tx-bad3', null, null) $$,
  '22023', 'invalid money direction', 'invalid money direction is refused'
);
select throws_ok(
  $$ select public.crm_ingest_money('in', 500, 'USD', 'supporter', current_date, 'kofi', '', null, null) $$,
  '22023', 'external_id is required for non-manual money entries', 'kofi money ingest requires non-blank external_id'
);

select lives_ok(
  $$ select public.crm_ingest_message('kofi', 'kofi-msg-1', 'Sample Supporter', null, 'Keep up the good work!') $$,
  'service_role can ingest a Ko-fi message'
);
select lives_ok(
  $$ select public.crm_ingest_message('kofi', 'kofi-msg-1', 'Sample Supporter', null, 'Duplicate body') $$,
  'replaying the same message external_id succeeds idempotently'
);
select throws_ok(
  $$ select public.crm_ingest_message('kofi', null, null, null, 'missing id') $$,
  '22023', 'external_id is required for non-manual messages', 'kofi message ingest requires non-blank external_id'
);
select throws_ok(
  $$ select public.crm_ingest_message('email', '   ', null, null, 'blank id') $$,
  '22023', 'external_id is required for non-manual messages', 'email message ingest requires non-blank external_id'
);
select throws_ok(
  $$ select public.crm_ingest_message('manual', null, null, null, '   ') $$,
  '22023', 'message body is required', 'blank message body is refused'
);

select lives_ok(
  $$ select public.crm_ingest_metric(current_date - 1, 'visits', 5, 'cloudflare', '') $$,
  'service_role can ingest yesterday visits metric'
);
select lives_ok(
  $$ select public.crm_ingest_metric(current_date, 'visits', 7, 'cloudflare', '') $$,
  'service_role can ingest today visits metric'
);
select lives_ok(
  $$ select public.crm_ingest_metric(current_date, 'visits', 10, 'cloudflare', '') $$,
  'service_role can upsert today visits metric'
);
select lives_ok(
  $$ select public.crm_ingest_metric(current_date, 'launch_signups_total', 42, 'kit', '') $$,
  'service_role can ingest launch_signups_total metric'
);
select throws_ok(
  $$ select public.crm_ingest_metric(current_date, 'visits', -1, 'cloudflare', '') $$,
  '22023', 'metric value must be non-negative', 'negative metric value is refused'
);

select lives_ok(
  $$ select public.crm_ingest_log('kit', true, 12, null) $$,
  'service_role can log ok ingest run'
);
select lives_ok(
  $$ select public.crm_ingest_log('cloudflare', false, 0, 'timeout') $$,
  'service_role can log failed ingest run'
);

reset role;
select is((select count(*)::int from crm.money_entries), 3, 'money ingest stored three distinct rows (USD, EUR, prior month)');
select is((select count(*)::int from crm.messages), 2, 'idempotent message ingest stored one additional row');
select is(
  (select value::int from crm.metric_daily where day = current_date and metric = 'visits' and dim = ''), 10,
  'metric upsert kept latest value'
);
select is((select count(*)::int from crm.ingest_runs), 2, 'ingest_runs recorded both runs');

-- ---- 6. Verified aal2 admin reads (with inbox audit & cursor paging), writes, validation, and MFA revocation (21 tests).
set local role authenticated;
set local "request.jwt.claims" to '{"sub": "00000000-0000-4000-8000-0000000000a1", "role": "authenticated", "aal": "aal2"}';
set local "request.jwt.claim.sub" to '00000000-0000-4000-8000-0000000000a1';

select throws_ok($$ select count(*) from crm.messages $$, '42501', null, 'even aal2 admin cannot query crm tables directly');

select lives_ok(
  $$ select public.crm_add_money('out', 500, 'hosting', current_date, 'Workers Paid') $$,
  'aal2 admin can add a manual expense entry'
);

select is(
  (public.crm_overview(30) - 'last_pull'),
  jsonb_build_object(
    'visits', 15,
    'launch_total', 42,
    'money_this_month', jsonb_build_array(
      jsonb_build_object('currency', 'EUR', 'in', 1000, 'out', 0, 'net', 1000),
      jsonb_build_object('currency', 'USD', 'in', 1500, 'out', 500, 'net', 1000)
    ),
    'new_messages', 2
  ),
  'crm_overview keeps currencies separate, uses calendar-month bounds for money, and keeps rolling window for visits'
);
select results_eq(
  $$ select array(select jsonb_object_keys(public.crm_overview(30) -> 'last_pull') order by 1) $$,
  $$ values (array['kit']) $$,
  'crm_overview last_pull includes only successful ingest runs'
);
select results_eq(
  $$ select day, value from public.crm_metric_series('visits', 30, '') $$,
  $$ values (current_date - 1, 5::bigint), (current_date, 10::bigint) $$,
  'aal2 admin reads crm_metric_series ordered by day'
);
select results_eq(
  $$ select external_id, status from public.crm_list_messages('new', 10) $$,
  $$ values ('kofi-msg-1'::text, 'new'::text), ('seed-msg-1'::text, 'new'::text) $$,
  'aal2 admin reads crm_list_messages newest first'
);
select results_eq(
  $$ select month, currency, money_in, money_out, net from public.crm_money_by_month(12) $$,
  $$ values
    ((date_trunc('month', current_date) - interval '1 month')::date, 'USD'::text, 0::bigint, 300::bigint, -300::bigint),
    (date_trunc('month', current_date)::date, 'EUR'::text, 1000::bigint, 0::bigint, 1000::bigint),
    (date_trunc('month', current_date)::date, 'USD'::text, 1500::bigint, 500::bigint, 1000::bigint) $$,
  'crm_money_by_month aggregates per month and per currency without mixing currencies'
);

-- Cursor-paged ledger export: 3 entries on current_date (plus 1 prior-month entry = 4 total) walked 2 at a time.
select is(
  (select count(*)::int from public.crm_list_money((date_trunc('month', current_date) - interval '1 month')::date, current_date, null, null, 2)),
  2,
  'crm_list_money page 1 returns p_limit rows'
);
select is(
  (
    with page1 as (
      select id, occurred_on
      from public.crm_list_money((date_trunc('month', current_date) - interval '1 month')::date, current_date, null, null, 2)
    ),
    last1 as (
      select occurred_on, id from page1 order by occurred_on desc, id desc limit 1
    ),
    page2 as (
      select m.id
      from last1, public.crm_list_money((date_trunc('month', current_date) - interval '1 month')::date, current_date, last1.occurred_on, last1.id, 2) m
    )
    select count(distinct id)::int from (select id from page1 union all select id from page2) all_rows
  ),
  4,
  'cursor-paged crm_list_money walks all 4 entries across same-day boundary without duplicates or skips'
);

select lives_ok(
  $$ select public.crm_set_message_status('00000000-0000-4000-8000-000000000c01', 'replied') $$,
  'aal2 admin can update message status'
);
select throws_ok(
  $$ select public.crm_set_message_status('00000000-0000-4000-8000-0000000000ff', 'read') $$,
  'P0002', 'message not found', 'updating an unknown message id is refused'
);

select throws_ok($$ select public.crm_overview(0) $$, '22023', 'days must be between 1 and 400', 'crm_overview rejects days = 0');
select throws_ok($$ select * from public.crm_list_messages('bad-status', 10) $$, '22023', 'unknown message status', 'crm_list_messages rejects bad status');
select throws_ok($$ select * from public.crm_list_money(current_date, current_date - 1) $$, '22023', 'invalid date range', 'crm_list_money rejects inverted dates');
select throws_ok(
  $$ select * from public.crm_list_money(current_date - 30, current_date, current_date, null, 10) $$,
  '22023', 'the next page needs both occurred_on and id of the last entry', 'crm_list_money rejects partial cursor'
);
select throws_ok($$ select public.crm_add_money('out', 0, 'hosting', current_date, 'zero') $$, '22023', 'amount_cents must be between 1 and 99999999', 'crm_add_money rejects zero cents');

reset role;
select results_eq(
  $$ select action, left(target, 14), detail - 'occurred_on'
     from crm.audit_log order by id $$,
  $$ values
    ('money_add'::text, 'money_entries:'::text, jsonb_build_object('direction', 'out', 'amount_cents', 500, 'category', 'hosting')),
    ('messages_view'::text, 'messages'::text, jsonb_build_object('status_filter', 'new', 'rows', 2)),
    ('message_status'::text, 'messages:00000'::text, jsonb_build_object('status', 'replied')) $$,
  'audit_log recorded money_add, atomic messages_view (content-free), and message_status, and none for unknown message refusal'
);

update auth.mfa_factors set status = 'unverified' where user_id = '00000000-0000-4000-8000-0000000000a1';
set local role authenticated;
select throws_ok(
  $$ select public.crm_overview(30) $$, '42501',
  'only the site owner, signed in with two-factor, can do this',
  'unenrolled/unverified MFA factor immediately blocks aal2 token from CRM RPCs'
);

-- ---- 7. Append-only audit_log and 2-year retention resolution (5 tests).
reset role;
select throws_ok(
  $$ update crm.audit_log set action = 'tampered' $$, '42501',
  'audit_log is append-only (rows under 2 years old cannot be modified or deleted)',
  'audit_log blocks updates'
);
select throws_ok(
  $$ delete from crm.audit_log $$, '42501',
  'audit_log is append-only (rows under 2 years old cannot be modified or deleted)',
  'audit_log blocks deleting rows under 2 years old'
);
select throws_ok(
  $$ truncate crm.audit_log $$, '42501',
  'audit_log is append-only (truncate is not allowed)',
  'audit_log blocks truncate'
);

insert into crm.audit_log (at, actor, action, target) values
  (now() - interval '2 years 1 day', '00000000-0000-4000-8000-0000000000a1', 'old_action', 'messages:old');

select is(crm.prune_audit_log(), 1::bigint, 'prune_audit_log deletes only rows older than 2 years');
select is((select count(*)::int from crm.audit_log), 3, 'recent audit_log rows remain untouched after pruning');

select * from finish();
rollback;
