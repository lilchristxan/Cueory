-- Owner-only CRM database schema, private tables, ingestion RPCs, and admin RPCs (Phase 1).
--
-- Turns docs/crm/schema-draft.sql into an executable, locked-down migration without altering any existing public
-- student tables or admin flag inbox tables. Incorporates all six review findings from PR #1335 (audit inbox reads,
-- keep currencies separate, calendar-month overview money bounds, cursor-paged ledger export, raise on missing message
-- status update, and require non-blank external_id for non-manual sources).
--
-- Security model (CLAUDE.md rule 1, SECURITY.md rules 1, 2, 5, 8, D-73, D-101, D-163):
--   - All five tables live in the private `crm` schema, which is NOT exposed by Supabase Data API (supabase/config.toml
--     exposes only `public` and `graphql_public`).
--   - `anon`, `authenticated`, and `service_role` receive zero grants on schema `crm` or any table, sequence, or
--     function inside it. Every `crm` table enables row-level security with an explicit restrictive `using (false)`
--     policy for `anon` and `authenticated` so the deny rule survives even an accidental future grant.
--   - Ingestion writes happen only through `public.crm_ingest_*` (`security definer`, `set search_path = ''`),
--     executable only by `service_role` (Edge Functions).
--   - Admin reads (`crm_overview`, `crm_metric_series`, `crm_list_messages`, `crm_list_money`, `crm_money_by_month`)
--     and admin writes (`crm_add_money`, `crm_set_message_status`) live in `public`, pin `set search_path = ''`,
--     revoke execute from `public`, `anon`, and `service_role`, grant execute to `authenticated`, and refuse any caller
--     unless `public.is_admin()` returns true (listed in `public.admins`, `authenticated` role, JWT `aal = 'aal2'`,
--     and a currently verified factor in `auth.mfa_factors`).
--
-- Open note resolution (2-year audit retention vs append-only trigger):
--   - Rather than disabling the append-only trigger during pruning (which requires `ALTER TABLE ... DISABLE TRIGGER`
--     and an `ACCESS EXCLUSIVE` lock) or checking a user-settable session GUC (which any caller could set if table
--     privileges were ever misconfigured), `crm.audit_no_change()` itself enforces retention: all `UPDATE`s are
--     always refused, `TRUNCATE` is refused by `crm.audit_no_truncate()`, and `DELETE` is refused unless
--     `OLD.at < now() - interval '2 years'`. Combined with zero `DELETE` grants for `anon`, `authenticated`, or
--     `service_role`, recent audit rows stay immutable while a scheduled job calling `crm.prune_audit_log()` can prune
--     rows older than 2 years cleanly once `pg_cron` availability on the free plan is confirmed.
--
-- Official docs referenced:
--   - Supabase Row Level Security: https://supabase.com/docs/guides/database/postgres/row-level-security
--   - Supabase Database Functions: https://supabase.com/docs/guides/database/functions
--   - Supabase Multi-Factor Authentication: https://supabase.com/docs/guides/auth/auth-mfa
--   - PostgREST errors (42501 -> 403/401, 22023 -> 400): https://docs.postgrest.org/en/v14/references/errors.html

create schema if not exists crm;

revoke all on schema crm from public, anon, authenticated, service_role;

alter default privileges for role postgres in schema crm
  revoke all on tables from anon, authenticated, service_role;

alter default privileges for role postgres in schema crm
  revoke all on sequences from anon, authenticated, service_role;

alter default privileges for role postgres in schema crm
  revoke all on functions from anon, authenticated, service_role;

-- ---------------------------------------------------------------------- crm.messages

-- Inbound feedback and supporter notes (email, Ko-fi notes, manual). "Flag or comment" stays in public.flags.
create table crm.messages (
  id           uuid primary key default gen_random_uuid(),
  source       text not null constraint crm_messages_source check (source in ('email', 'kofi', 'manual')),
  external_id  text constraint crm_messages_external_id_shape
                 check (external_id is null or (char_length(external_id) between 1 and 200 and external_id !~ '[\x01-\x1f\x7f]')),
  received_at  timestamptz not null default now(),
  sender_label text constraint crm_messages_sender_shape
                 check (sender_label is null or (char_length(sender_label) between 1 and 120 and sender_label !~ '[\x01-\x1f\x7f]')),
  subject      text constraint crm_messages_subject_shape
                 check (subject is null or (char_length(subject) between 1 and 200 and subject !~ '[\x01-\x1f\x7f]')),
  body         text not null constraint crm_messages_body_shape
                 check (char_length(btrim(body)) >= 1 and char_length(body) <= 5000 and body !~ '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]'),
  status       text not null default 'new' constraint crm_messages_status check (status in ('new', 'read', 'replied', 'archived')),
  note         text constraint crm_messages_note_shape
                 check (note is null or (char_length(btrim(note)) >= 1 and char_length(note) <= 2000 and note !~ '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]')),
  constraint crm_messages_source_external_unique unique (source, external_id),
  constraint crm_messages_external_id_required check (source = 'manual' or (external_id is not null and btrim(external_id) <> ''))
);

comment on table crm.messages is
  'Owner-only CRM inbound messages (Ko-fi notes, email, manual). Private crm schema; no website grants.';

create index crm_messages_status_received_idx on crm.messages (status, received_at desc, id);
create index crm_messages_received_idx on crm.messages (received_at desc, id);

-- ----------------------------------------------------------------- crm.money_entries

-- Money in and out. Whole cents, strictly positive; direction ('in' | 'out') carries the sign.
create table crm.money_entries (
  id              uuid primary key default gen_random_uuid(),
  direction       text not null constraint crm_money_direction check (direction in ('in', 'out')),
  amount_cents    bigint not null constraint crm_money_amount_positive check (amount_cents > 0 and amount_cents < 100000000),
  currency        text not null default 'USD' constraint crm_money_currency check (currency ~ '^[A-Z]{3}$'),
  category        text not null constraint crm_money_category
                    check (category in ('supporter', 'domain', 'hosting', 'email', 'tools', 'fees', 'other')),
  occurred_on     date not null,
  source          text not null constraint crm_money_source check (source in ('kofi', 'manual')),
  external_id     text constraint crm_money_external_id_shape
                    check (external_id is null or (char_length(external_id) between 1 and 200 and external_id !~ '[\x01-\x1f\x7f]')),
  supporter_label text constraint crm_money_supporter_shape
                    check (supporter_label is null or (char_length(supporter_label) between 1 and 120 and supporter_label !~ '[\x01-\x1f\x7f]')),
  note            text constraint crm_money_note_shape
                    check (note is null or (char_length(btrim(note)) >= 1 and char_length(note) <= 500 and note !~ '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]')),
  recurring       boolean not null default false,
  created_at      timestamptz not null default now(),
  constraint crm_money_source_external_unique unique (source, external_id),
  constraint crm_money_external_id_required check (source = 'manual' or (external_id is not null and btrim(external_id) <> ''))
);

comment on table crm.money_entries is
  'Owner-only CRM money entries in whole positive cents with direction in/out. Private crm schema; no website grants.';

create index crm_money_occurred_id_idx on crm.money_entries (occurred_on, id);

-- ------------------------------------------------------------------ crm.metric_daily

-- Daily metric snapshots (counts only, never personal data).
create table crm.metric_daily (
  day       date not null,
  metric    text not null constraint crm_metric_name check (metric in (
              'visits', 'pageviews', 'launch_signups', 'launch_signups_total',
              'accounts_total', 'accounts_new', 'open_flags'
            )),
  value     bigint not null constraint crm_metric_value_nonneg check (value >= 0),
  source    text not null constraint crm_metric_source check (source in ('cloudflare', 'kit', 'supabase')),
  dim       text not null default '' constraint crm_metric_dim_shape
              check (char_length(dim) <= 200 and dim !~ '[\x01-\x1f\x7f]'),
  pulled_at timestamptz not null default now(),
  primary key (day, metric, dim)
);

comment on table crm.metric_daily is
  'Owner-only daily aggregate metrics (counts only, never emails or student details). Private crm schema.';

create index crm_metric_daily_lookup_idx on crm.metric_daily (metric, dim, day);

-- ------------------------------------------------------------------- crm.ingest_runs

-- Ingestion health log so the dashboard can show honest last-updated timestamps.
create table crm.ingest_runs (
  id           bigint generated always as identity primary key,
  source       text not null constraint crm_ingest_runs_source check (source in ('kofi', 'kit', 'cloudflare', 'supabase')),
  ran_at       timestamptz not null default now(),
  ok           boolean not null,
  rows_written integer not null default 0 constraint crm_ingest_runs_rows_nonneg check (rows_written >= 0),
  error        text constraint crm_ingest_runs_error_shape
                 check (error is null or (char_length(btrim(error)) >= 1 and char_length(error) <= 500 and error !~ '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]'))
);

comment on table crm.ingest_runs is
  'Owner-only ingestion run log (success/failure and row count; short non-secret errors only). Private crm schema.';

create index crm_ingest_runs_source_ran_idx on crm.ingest_runs (source, ran_at desc);

-- --------------------------------------------------------------------- crm.audit_log

-- Append-only admin action and inbox-read audit log; rows under 2 years old cannot be modified or deleted (D-163).
create table crm.audit_log (
  id     bigint generated always as identity primary key,
  at     timestamptz not null default now(),
  actor  uuid not null,
  action text not null constraint crm_audit_action_shape
           check (char_length(btrim(action)) between 1 and 60 and action !~ '[\x01-\x1f\x7f]'),
  target text constraint crm_audit_target_shape
           check (target is null or (char_length(btrim(target)) between 1 and 120 and target !~ '[\x01-\x1f\x7f]')),
  detail jsonb not null default '{}'::jsonb
           constraint crm_audit_detail_object check (jsonb_typeof(detail) = 'object')
);

comment on table crm.audit_log is
  'Append-only CRM admin audit log; rows under 2 years old are immutable, rows >= 2 years old may be pruned (D-163).';

create index crm_audit_log_at_idx on crm.audit_log (at);

create function crm.audit_no_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and old.at < now() - interval '2 years' then
    return old;
  end if;
  raise exception 'audit_log is append-only (rows under 2 years old cannot be modified or deleted)'
    using errcode = '42501';
end;
$$;

revoke execute on function crm.audit_no_change() from public, anon, authenticated, service_role;

create function crm.audit_no_truncate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_log is append-only (truncate is not allowed)'
    using errcode = '42501';
end;
$$;

revoke execute on function crm.audit_no_truncate() from public, anon, authenticated, service_role;

create trigger audit_no_update
  before update or delete on crm.audit_log
  for each row execute function crm.audit_no_change();

create trigger audit_no_truncate
  before truncate on crm.audit_log
  for each statement execute function crm.audit_no_truncate();

create function crm.prune_audit_log()
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  deleted_rows bigint;
begin
  delete from crm.audit_log
    where at < now() - interval '2 years';
  get diagnostics deleted_rows = row_count;
  return deleted_rows;
end;
$$;

comment on function crm.prune_audit_log() is
  'Deletes audit_log rows older than 2 years for scheduled retention; blocked on newer rows by audit_no_update.';

revoke execute on function crm.prune_audit_log() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------- Table RLS & explicit denies

alter table crm.messages      enable row level security;
alter table crm.money_entries enable row level security;
alter table crm.metric_daily  enable row level security;
alter table crm.ingest_runs   enable row level security;
alter table crm.audit_log     enable row level security;

revoke all on all tables in schema crm from public, anon, authenticated, service_role;
revoke all on all sequences in schema crm from public, anon, authenticated, service_role;
revoke all on all functions in schema crm from public, anon, authenticated, service_role;

create policy "no website role reads or writes crm_messages"
  on crm.messages as restrictive for all to anon, authenticated
  using (false) with check (false);

create policy "no website role reads or writes crm_money_entries"
  on crm.money_entries as restrictive for all to anon, authenticated
  using (false) with check (false);

create policy "no website role reads or writes crm_metric_daily"
  on crm.metric_daily as restrictive for all to anon, authenticated
  using (false) with check (false);

create policy "no website role reads or writes crm_ingest_runs"
  on crm.ingest_runs as restrictive for all to anon, authenticated
  using (false) with check (false);

create policy "no website role reads or writes crm_audit_log"
  on crm.audit_log as restrictive for all to anon, authenticated
  using (false) with check (false);

-- ------------------------------------------------------ Ingestion functions (service_role only)

create function public.crm_ingest_money(
  p_direction text,
  p_cents bigint,
  p_currency text,
  p_category text,
  p_on date,
  p_source text,
  p_external_id text,
  p_label text,
  p_note text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_external_id text;
  v_label text;
  v_note text;
begin
  if p_direction is null or p_direction <> all (array['in', 'out']) then
    raise exception 'invalid money direction' using errcode = '22023';
  end if;
  if p_cents is null or p_cents <= 0 or p_cents >= 100000000 then
    raise exception 'amount_cents must be between 1 and 99999999' using errcode = '22023';
  end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$' then
    raise exception 'currency must be a 3-letter uppercase code' using errcode = '22023';
  end if;
  if p_category is null or p_category <> all (array['supporter', 'domain', 'hosting', 'email', 'tools', 'fees', 'other']) then
    raise exception 'invalid money category' using errcode = '22023';
  end if;
  if p_on is null then
    raise exception 'occurred_on is required' using errcode = '22023';
  end if;
  if p_source is null or p_source <> all (array['kofi', 'manual']) then
    raise exception 'invalid money source' using errcode = '22023';
  end if;

  v_external_id := nullif(left(btrim(regexp_replace(coalesce(p_external_id, ''), '[\x01-\x1f\x7f]', '', 'g')), 200), '');
  if p_source <> 'manual' and v_external_id is null then
    raise exception 'external_id is required for non-manual money entries' using errcode = '22023';
  end if;

  v_label := nullif(left(btrim(regexp_replace(coalesce(p_label, ''), '[\x01-\x1f\x7f]', '', 'g')), 120), '');
  v_note := nullif(left(btrim(regexp_replace(coalesce(p_note, ''), '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]', '', 'g')), 500), '');

  insert into crm.money_entries (
    direction, amount_cents, currency, category, occurred_on, source, external_id, supporter_label, note
  )
  values (
    p_direction, p_cents, p_currency, p_category, p_on, p_source, v_external_id, v_label, v_note
  )
  on conflict (source, external_id) do nothing;
end;
$$;

comment on function public.crm_ingest_money(text, bigint, text, text, date, text, text, text, text) is
  'Idempotently ingests a CRM money entry; callable by service_role only.';

revoke execute on function public.crm_ingest_money(text, bigint, text, text, date, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.crm_ingest_money(text, bigint, text, text, date, text, text, text, text)
  to service_role;

create function public.crm_ingest_message(
  p_source text,
  p_external_id text,
  p_sender text,
  p_subject text,
  p_body text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_external_id text;
  v_sender text;
  v_subject text;
  v_body text;
begin
  if p_source is null or p_source <> all (array['email', 'kofi', 'manual']) then
    raise exception 'invalid message source' using errcode = '22023';
  end if;

  v_external_id := nullif(left(btrim(regexp_replace(coalesce(p_external_id, ''), '[\x01-\x1f\x7f]', '', 'g')), 200), '');
  if p_source <> 'manual' and v_external_id is null then
    raise exception 'external_id is required for non-manual messages' using errcode = '22023';
  end if;

  v_sender := nullif(left(btrim(regexp_replace(coalesce(p_sender, ''), '[\x01-\x1f\x7f]', '', 'g')), 120), '');
  v_subject := nullif(left(btrim(regexp_replace(coalesce(p_subject, ''), '[\x01-\x1f\x7f]', '', 'g')), 200), '');
  v_body := nullif(left(btrim(regexp_replace(coalesce(p_body, ''), '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]', '', 'g')), 5000), '');

  if v_body is null then
    raise exception 'message body is required' using errcode = '22023';
  end if;

  insert into crm.messages (source, external_id, sender_label, subject, body)
  values (p_source, v_external_id, v_sender, v_subject, v_body)
  on conflict (source, external_id) do nothing;
end;
$$;

comment on function public.crm_ingest_message(text, text, text, text, text) is
  'Idempotently ingests a CRM message; callable by service_role only.';

revoke execute on function public.crm_ingest_message(text, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.crm_ingest_message(text, text, text, text, text)
  to service_role;

create function public.crm_ingest_metric(
  p_day date,
  p_metric text,
  p_value bigint,
  p_source text,
  p_dim text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dim text;
begin
  if p_day is null then
    raise exception 'day is required' using errcode = '22023';
  end if;
  if p_metric is null or p_metric <> all (array[
    'visits', 'pageviews', 'launch_signups', 'launch_signups_total', 'accounts_total', 'accounts_new', 'open_flags'
  ]) then
    raise exception 'unknown metric' using errcode = '22023';
  end if;
  if p_value is null or p_value < 0 then
    raise exception 'metric value must be non-negative' using errcode = '22023';
  end if;
  if p_source is null or p_source <> all (array['cloudflare', 'kit', 'supabase']) then
    raise exception 'invalid metric source' using errcode = '22023';
  end if;
  if p_dim is null then
    raise exception 'dim cannot be null' using errcode = '22023';
  end if;

  v_dim := left(btrim(regexp_replace(p_dim, '[\x01-\x1f\x7f]', '', 'g')), 200);

  insert into crm.metric_daily (day, metric, value, source, dim)
  values (p_day, p_metric, p_value, p_source, v_dim)
  on conflict (day, metric, dim) do update
    set value = excluded.value,
        source = excluded.source,
        pulled_at = now();
end;
$$;

comment on function public.crm_ingest_metric(date, text, bigint, text, text) is
  'Upserts a daily CRM aggregate metric snapshot; callable by service_role only.';

revoke execute on function public.crm_ingest_metric(date, text, bigint, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.crm_ingest_metric(date, text, bigint, text, text)
  to service_role;

create function public.crm_ingest_log(
  p_source text,
  p_ok boolean,
  p_rows integer,
  p_error text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_error text;
begin
  if p_source is null or p_source <> all (array['kofi', 'kit', 'cloudflare', 'supabase']) then
    raise exception 'invalid ingest source' using errcode = '22023';
  end if;
  if p_ok is null then
    raise exception 'ok status is required' using errcode = '22023';
  end if;
  if p_rows is null or p_rows < 0 then
    raise exception 'rows_written must be non-negative' using errcode = '22023';
  end if;

  v_error := nullif(left(btrim(regexp_replace(coalesce(p_error, ''), '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]', '', 'g')), 500), '');

  insert into crm.ingest_runs (source, ok, rows_written, error)
  values (p_source, p_ok, p_rows, v_error);
end;
$$;

comment on function public.crm_ingest_log(text, boolean, integer, text) is
  'Records an ingestion run outcome; callable by service_role only.';

revoke execute on function public.crm_ingest_log(text, boolean, integer, text)
  from public, anon, authenticated, service_role;
grant execute on function public.crm_ingest_log(text, boolean, integer, text)
  to service_role;

-- ---------------------------------------------------------- Admin read API (is_admin() required)

create function public.crm_overview(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'only the site owner, signed in with two-factor, can do this' using errcode = '42501';
  end if;

  if crm_overview.p_days is null or crm_overview.p_days not between 1 and 400 then
    raise exception 'days must be between 1 and 400' using errcode = '22023';
  end if;

  return jsonb_build_object(
    'visits', coalesce((
      select sum(m.value)
      from crm.metric_daily m
      where m.metric = 'visits' and m.dim = '' and m.day > current_date - crm_overview.p_days
    ), 0)::bigint,
    'launch_total', (
      select m.value
      from crm.metric_daily m
      where m.metric = 'launch_signups_total' and m.dim = ''
      order by m.day desc
      limit 1
    ),
    -- Money uses calendar-month bounds (this month so far), never the rolling traffic window, and keeps currencies separate.
    'money_this_month', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'currency', m.currency,
          'in', m.money_in,
          'out', m.money_out,
          'net', m.money_in - m.money_out
        )
        order by m.currency
      )
      from (
        select e.currency,
               coalesce(sum(e.amount_cents) filter (where e.direction = 'in'), 0)::bigint as money_in,
               coalesce(sum(e.amount_cents) filter (where e.direction = 'out'), 0)::bigint as money_out
        from crm.money_entries e
        where e.occurred_on >= date_trunc('month', current_date)::date
          and e.occurred_on < (date_trunc('month', current_date) + interval '1 month')::date
        group by e.currency
      ) m
    ), '[]'::jsonb),
    'new_messages', (
      select count(*)
      from crm.messages msg
      where msg.status = 'new'
    ),
    'last_pull', coalesce((
      select jsonb_object_agg(s.source, s.ran_at)
      from (
        select distinct on (r.source) r.source, r.ran_at
        from crm.ingest_runs r
        where r.ok
        order by r.source, r.ran_at desc
      ) s
    ), '{}'::jsonb)
  );
end;
$$;

comment on function public.crm_overview(integer) is
  'Owner-only CRM overview counts, traffic window, and calendar-month currency-separated totals; admin with two-factor only.';

revoke execute on function public.crm_overview(integer) from public, anon, authenticated, service_role;
grant execute on function public.crm_overview(integer) to authenticated;

create function public.crm_metric_series(
  p_metric text,
  p_days integer default 30,
  p_dim text default ''
)
returns table (
  day date,
  value bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'only the site owner, signed in with two-factor, can do this' using errcode = '42501';
  end if;

  if crm_metric_series.p_metric is null or crm_metric_series.p_metric <> all (array[
    'visits', 'pageviews', 'launch_signups', 'launch_signups_total', 'accounts_total', 'accounts_new', 'open_flags'
  ]) then
    raise exception 'unknown metric' using errcode = '22023';
  end if;
  if crm_metric_series.p_days is null or crm_metric_series.p_days not between 1 and 400 then
    raise exception 'days must be between 1 and 400' using errcode = '22023';
  end if;
  if crm_metric_series.p_dim is null or char_length(crm_metric_series.p_dim) > 200
     or crm_metric_series.p_dim ~ '[\x01-\x1f\x7f]' then
    raise exception 'invalid metric dimension' using errcode = '22023';
  end if;

  return query
    select m.day, m.value
    from crm.metric_daily m
    where m.metric = crm_metric_series.p_metric
      and m.dim = crm_metric_series.p_dim
      and m.day > current_date - crm_metric_series.p_days
    order by m.day;
end;
$$;

comment on function public.crm_metric_series(text, integer, text) is
  'Owner-only CRM daily metric series; admin with two-factor only.';

revoke execute on function public.crm_metric_series(text, integer, text) from public, anon, authenticated, service_role;
grant execute on function public.crm_metric_series(text, integer, text) to authenticated;

-- Reading the inbox exposes message bodies, so each successful call atomically records a content-free audit row (VOLATILE).
create function public.crm_list_messages(
  p_status text default null,
  p_limit integer default 100
)
returns table (
  id uuid,
  source text,
  external_id text,
  received_at timestamptz,
  sender_label text,
  subject text,
  body text,
  status text,
  note text
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not public.is_admin() then
    raise exception 'only the site owner, signed in with two-factor, can do this' using errcode = '42501';
  end if;

  if crm_list_messages.p_status is not null
     and crm_list_messages.p_status <> all (array['new', 'read', 'replied', 'archived']) then
    raise exception 'unknown message status' using errcode = '22023';
  end if;
  if crm_list_messages.p_limit is null or crm_list_messages.p_limit not between 1 and 200 then
    raise exception 'limit must be between 1 and 200' using errcode = '22023';
  end if;

  return query
    select m.id, m.source, m.external_id, m.received_at, m.sender_label, m.subject, m.body, m.status, m.note
    from crm.messages m
    where crm_list_messages.p_status is null or m.status = crm_list_messages.p_status
    order by m.received_at desc, m.id
    limit crm_list_messages.p_limit;

  get diagnostics v_count = row_count;

  insert into crm.audit_log (actor, action, target, detail)
  values (
    (select auth.uid()),
    'messages_view',
    'messages',
    jsonb_build_object('status_filter', crm_list_messages.p_status, 'rows', v_count)
  );
end;
$$;

comment on function public.crm_list_messages(text, integer) is
  'Owner-only CRM messages list + atomic content-free messages_view audit row; admin with two-factor only.';

revoke execute on function public.crm_list_messages(text, integer) from public, anon, authenticated, service_role;
grant execute on function public.crm_list_messages(text, integer) to authenticated;

-- Cursor-paged with stable (occurred_on, id) ordering so tax/ledger exports walk every row once even past 1,000 rows on one day.
create function public.crm_list_money(
  p_from date,
  p_to date,
  p_after_on date default null,
  p_after_id uuid default null,
  p_limit integer default 500
)
returns table (
  id uuid,
  direction text,
  amount_cents bigint,
  currency text,
  category text,
  occurred_on date,
  source text,
  external_id text,
  supporter_label text,
  note text,
  recurring boolean,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'only the site owner, signed in with two-factor, can do this' using errcode = '42501';
  end if;

  if crm_list_money.p_from is null or crm_list_money.p_to is null or crm_list_money.p_from > crm_list_money.p_to then
    raise exception 'invalid date range' using errcode = '22023';
  end if;
  if (crm_list_money.p_after_on is null) <> (crm_list_money.p_after_id is null) then
    raise exception 'the next page needs both occurred_on and id of the last entry' using errcode = '22023';
  end if;
  if crm_list_money.p_limit is null or crm_list_money.p_limit not between 1 and 1000 then
    raise exception 'limit must be between 1 and 1000' using errcode = '22023';
  end if;

  return query
    select e.id, e.direction, e.amount_cents, e.currency, e.category, e.occurred_on,
           e.source, e.external_id, e.supporter_label, e.note, e.recurring, e.created_at
    from crm.money_entries e
    where e.occurred_on between crm_list_money.p_from and crm_list_money.p_to
      and (
        crm_list_money.p_after_on is null
        or (e.occurred_on, e.id) > (crm_list_money.p_after_on, crm_list_money.p_after_id)
      )
    order by e.occurred_on, e.id
    limit crm_list_money.p_limit;
end;
$$;

comment on function public.crm_list_money(date, date, date, uuid, integer) is
  'Owner-only cursor-paged CRM money entries in a date range; admin with two-factor only.';

revoke execute on function public.crm_list_money(date, date, date, uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.crm_list_money(date, date, date, uuid, integer) to authenticated;

create function public.crm_money_by_month(p_months integer default 12)
returns table (
  month date,
  currency text,
  money_in bigint,
  money_out bigint,
  net bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'only the site owner, signed in with two-factor, can do this' using errcode = '42501';
  end if;

  if crm_money_by_month.p_months is null or crm_money_by_month.p_months not between 1 and 36 then
    raise exception 'months must be between 1 and 36' using errcode = '22023';
  end if;

  -- Grouped by currency so amounts in different currencies are never combined into one balance.
  return query
    select date_trunc('month', e.occurred_on)::date,
           e.currency,
           coalesce(sum(e.amount_cents) filter (where e.direction = 'in'), 0)::bigint,
           coalesce(sum(e.amount_cents) filter (where e.direction = 'out'), 0)::bigint,
           coalesce(sum(e.amount_cents) filter (where e.direction = 'in'), 0)::bigint
             - coalesce(sum(e.amount_cents) filter (where e.direction = 'out'), 0)::bigint
    from crm.money_entries e
    where e.occurred_on >= (date_trunc('month', current_date) - make_interval(months => crm_money_by_month.p_months - 1))::date
    group by 1, 2
    order by 1, 2;
end;
$$;

comment on function public.crm_money_by_month(integer) is
  'Owner-only CRM monthly money totals in whole cents, grouped by currency; admin with two-factor only.';

revoke execute on function public.crm_money_by_month(integer) from public, anon, authenticated, service_role;
grant execute on function public.crm_money_by_month(integer) to authenticated;

-- --------------------------------------------------------- Admin write API (is_admin() + audit row)

create function public.crm_add_money(
  p_direction text,
  p_cents bigint,
  p_category text,
  p_on date,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_note text;
begin
  if not public.is_admin() then
    raise exception 'only the site owner, signed in with two-factor, can do this' using errcode = '42501';
  end if;

  if crm_add_money.p_direction is null or crm_add_money.p_direction <> all (array['in', 'out']) then
    raise exception 'invalid money direction' using errcode = '22023';
  end if;
  if crm_add_money.p_cents is null or crm_add_money.p_cents <= 0 or crm_add_money.p_cents >= 100000000 then
    raise exception 'amount_cents must be between 1 and 99999999' using errcode = '22023';
  end if;
  if crm_add_money.p_category is null
     or crm_add_money.p_category <> all (array['supporter', 'domain', 'hosting', 'email', 'tools', 'fees', 'other']) then
    raise exception 'invalid money category' using errcode = '22023';
  end if;
  if crm_add_money.p_on is null then
    raise exception 'occurred_on is required' using errcode = '22023';
  end if;

  v_note := nullif(btrim(crm_add_money.p_note), '');
  if v_note is not null and (char_length(v_note) > 500 or v_note ~ '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]') then
    raise exception 'note must be up to 500 characters of plain text' using errcode = '22023';
  end if;

  insert into crm.money_entries (direction, amount_cents, category, occurred_on, source, note)
  values (crm_add_money.p_direction, crm_add_money.p_cents, crm_add_money.p_category, crm_add_money.p_on, 'manual', v_note)
  returning id into v_id;

  insert into crm.audit_log (actor, action, target, detail)
  values (
    (select auth.uid()),
    'money_add',
    'money_entries:' || v_id::text,
    jsonb_build_object(
      'direction', crm_add_money.p_direction,
      'amount_cents', crm_add_money.p_cents,
      'category', crm_add_money.p_category,
      'occurred_on', crm_add_money.p_on
    )
  );

  return v_id;
end;
$$;

comment on function public.crm_add_money(text, bigint, text, date, text) is
  'Owner-only manual CRM money entry + append-only audit row; admin with two-factor only.';

revoke execute on function public.crm_add_money(text, bigint, text, date, text) from public, anon, authenticated, service_role;
grant execute on function public.crm_add_money(text, bigint, text, date, text) to authenticated;

create function public.crm_set_message_status(
  p_id uuid,
  p_status text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'only the site owner, signed in with two-factor, can do this' using errcode = '42501';
  end if;

  if crm_set_message_status.p_id is null then
    raise exception 'message not found' using errcode = 'P0002';
  end if;
  if crm_set_message_status.p_status is null
     or crm_set_message_status.p_status <> all (array['new', 'read', 'replied', 'archived']) then
    raise exception 'unknown message status' using errcode = '22023';
  end if;

  update crm.messages m
    set status = crm_set_message_status.p_status
    where m.id = crm_set_message_status.p_id;

  if not found then
    raise exception 'message not found' using errcode = 'P0002';
  end if;

  insert into crm.audit_log (actor, action, target, detail)
  values (
    (select auth.uid()),
    'message_status',
    'messages:' || crm_set_message_status.p_id::text,
    jsonb_build_object('status', crm_set_message_status.p_status)
  );
end;
$$;

comment on function public.crm_set_message_status(uuid, text) is
  'Owner-only CRM message status update + append-only audit row; admin with two-factor only.';

revoke execute on function public.crm_set_message_status(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.crm_set_message_status(uuid, text) to authenticated;

-- Retention note (D-163): once pg_cron availability on the Supabase free plan is confirmed, schedule:
--   select cron.schedule('crm-audit-prune', '0 4 * * *', $$select crm.prune_audit_log()$$);
