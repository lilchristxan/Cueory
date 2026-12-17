-- DRAFT ONLY. Not in the repo, not applied anywhere. Needs Christian's approval (database policies = needs-christian).
-- Cueory CRM foundation. Private schema "crm": not in Supabase's exposed API schemas, RLS on, no grants to anon/authenticated.
-- Admin reads go through public.crm_* functions that start with is_admin() (existing, D-101: admins row + aal2).
-- Ingestion writes go through crm_ingest_* functions callable only by service_role (used by Edge Functions).
-- Assumes existing public.is_admin() returns boolean. Names are proposals.

create schema if not exists crm;
revoke all on schema crm from public, anon, authenticated;

-- 1. Messages inbox (email feedback, Ko-fi notes). Flag-or-comment reports stay in public.flags (read via existing admin_list_flags).
create table crm.messages (
  id           uuid primary key default gen_random_uuid(),
  source       text not null check (source in ('email','kofi','manual')),
  external_id  text,                                  -- Ko-fi message_id / email Message-ID, for idempotent inserts
  received_at  timestamptz not null default now(),
  sender_label text check (char_length(sender_label) <= 120),  -- display name or address; NULL when not shared
  subject      text check (char_length(subject) <= 200),
  body         text not null check (char_length(body) between 1 and 5000),
  status       text not null default 'new' check (status in ('new','read','replied','archived')),
  note         text check (char_length(note) <= 2000),          -- Christian's private note (Phase 3)
  unique (source, external_id),
  -- deduplication relies on the external id: required (non-blank) for every source except manual entries
  check (source = 'manual' or (external_id is not null and btrim(external_id) <> ''))
);
create index on crm.messages (status, received_at desc);

-- 2. Money in and out. Whole cents, always positive; direction carries the sign.
create table crm.money_entries (
  id           uuid primary key default gen_random_uuid(),
  direction    text not null check (direction in ('in','out')),
  amount_cents bigint not null check (amount_cents > 0 and amount_cents < 100000000),
  currency     text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  category     text not null check (category in ('supporter','domain','hosting','email','tools','fees','other')),
  occurred_on  date not null,
  source       text not null check (source in ('kofi','manual')),
  external_id  text,                                  -- Ko-fi kofi_transaction_id
  supporter_label text check (char_length(supporter_label) <= 120), -- optional, only if supporter chose to share; no email stored
  note         text check (char_length(note) <= 500),
  recurring    boolean not null default false,        -- manual entries repeated monthly (Phase 2)
  created_at   timestamptz not null default now(),
  unique (source, external_id),
  check (source = 'manual' or (external_id is not null and btrim(external_id) <> ''))
);
create index on crm.money_entries (occurred_on, id);

-- 3. Daily metric snapshots (one row per metric per day). Counts only, never personal data.
create table crm.metric_daily (
  day     date not null,
  metric  text not null check (metric in
          ('visits','pageviews','launch_signups','launch_signups_total','accounts_total','accounts_new','open_flags')),
  value   bigint not null check (value >= 0),
  source  text not null check (source in ('cloudflare','kit','supabase')),
  dim     text not null default '',                   -- optional split: a page path or campaign source (/from/<source>)
  pulled_at timestamptz not null default now(),
  primary key (day, metric, dim)
);

-- 4. Ingest health: did each pull/webhook work? Lets the dashboard say "last updated" honestly.
create table crm.ingest_runs (
  id bigint generated always as identity primary key,
  source text not null check (source in ('kofi','kit','cloudflare','supabase')),
  ran_at timestamptz not null default now(),
  ok boolean not null,
  rows_written int not null default 0,
  error text check (char_length(error) <= 500)        -- short message only, never a secret or payload
);

-- 5. Audit log: append-only; every admin write and every admin view of messages. Kept 2 years (D-163).
create table crm.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid not null,                                -- auth.uid() of the admin
  action text not null check (char_length(action) <= 60),
  target text check (char_length(target) <= 120),     -- e.g. 'money_entries:<id>'; no content
  detail jsonb not null default '{}'
);
create function crm.audit_no_change() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'audit_log is append-only'; end $$;
create trigger audit_no_update before update or delete on crm.audit_log
  for each row execute function crm.audit_no_change();

-- RLS on every table, with NO policies: nothing but the table owner and service_role (which bypasses RLS) can touch rows.
alter table crm.messages      enable row level security;
alter table crm.money_entries enable row level security;
alter table crm.metric_daily  enable row level security;
alter table crm.ingest_runs   enable row level security;
alter table crm.audit_log     enable row level security;
revoke all on all tables in schema crm from public, anon, authenticated;

-- ===== Ingestion functions (service_role only; called by Edge Functions) =====
create function public.crm_ingest_money(p_direction text, p_cents bigint, p_currency text, p_category text,
  p_on date, p_source text, p_external_id text, p_label text, p_note text)
returns void language sql security definer set search_path = '' as $$
  insert into crm.money_entries(direction, amount_cents, currency, category, occurred_on, source, external_id, supporter_label, note)
  values (p_direction, p_cents, p_currency, p_category, p_on, p_source, p_external_id, left(p_label,120), left(p_note,500))
  on conflict (source, external_id) do nothing;
$$;

create function public.crm_ingest_message(p_source text, p_external_id text, p_sender text, p_subject text, p_body text)
returns void language sql security definer set search_path = '' as $$
  insert into crm.messages(source, external_id, sender_label, subject, body)
  values (p_source, p_external_id, left(p_sender,120), left(p_subject,200), left(p_body,5000))
  on conflict (source, external_id) do nothing;
$$;

create function public.crm_ingest_metric(p_day date, p_metric text, p_value bigint, p_source text, p_dim text default '')
returns void language sql security definer set search_path = '' as $$
  insert into crm.metric_daily(day, metric, value, source, dim) values (p_day, p_metric, p_value, p_source, p_dim)
  on conflict (day, metric, dim) do update set value = excluded.value, pulled_at = now();
$$;

create function public.crm_ingest_log(p_source text, p_ok boolean, p_rows int, p_error text)
returns void language sql security definer set search_path = '' as $$
  insert into crm.ingest_runs(source, ok, rows_written, error) values (p_source, p_ok, p_rows, left(p_error,500));
$$;

-- ===== Admin read API (each starts with is_admin(); refuses with 42501 like the existing admin functions) =====
create function public.crm_overview(p_days int default 30)
returns jsonb language plpgsql security definer set search_path = '' stable as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'visits',      (select coalesce(sum(value),0) from crm.metric_daily where metric='visits' and dim='' and day > current_date - p_days),
    'launch_total',(select value from crm.metric_daily where metric='launch_signups_total' order by day desc limit 1),
    -- money uses calendar-month bounds (this month so far), never the rolling traffic window, and is grouped by currency
    'money_this_month', (select coalesce(jsonb_agg(jsonb_build_object('currency', currency, 'in', money_in, 'out', money_out, 'net', money_in - money_out) order by currency), '[]'::jsonb)
                         from (select currency,
                                      coalesce(sum(amount_cents) filter (where direction='in'),0)::bigint  as money_in,
                                      coalesce(sum(amount_cents) filter (where direction='out'),0)::bigint as money_out
                               from crm.money_entries
                               where occurred_on >= date_trunc('month', current_date)::date
                                 and occurred_on <  (date_trunc('month', current_date) + interval '1 month')::date
                               group by currency) m),
    'new_messages',(select count(*) from crm.messages where status='new'),
    'last_pull',   (select jsonb_object_agg(source, ran_at) from (select distinct on (source) source, ran_at from crm.ingest_runs where ok order by source, ran_at desc) s)
  );
end $$;

create function public.crm_metric_series(p_metric text, p_days int default 30, p_dim text default '')
returns table(day date, value bigint) language plpgsql security definer set search_path = '' stable as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return query select m.day, m.value from crm.metric_daily m
    where m.metric = p_metric and m.dim = p_dim and m.day > current_date - least(p_days, 400) order by m.day;
end $$;

create function public.crm_list_messages(p_status text default null, p_limit int default 100)
returns setof crm.messages language plpgsql security definer set search_path = '' volatile as $$
-- Reading the inbox shows message bodies, so every successful read writes one content-free audit row in the same
-- transaction (VOLATILE, not STABLE). Test: one successful call records exactly one 'messages_view' event.
declare v_count int;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return query select * from crm.messages where (p_status is null or status = p_status)
    order by received_at desc, id limit least(greatest(p_limit, 1), 200);
  get diagnostics v_count = row_count;
  insert into crm.audit_log(actor, action, target, detail)
  values (auth.uid(), 'messages_view', 'messages', jsonb_build_object('status_filter', p_status, 'rows', v_count));
end $$;

-- Paged with a stable order (occurred_on, id) so an export can walk every row exactly once, even 1,001 on one day:
-- pass the last row's occurred_on and id as the cursor for the next page. Test: a full export returns each row once.
create function public.crm_list_money(p_from date, p_to date, p_after_on date default null, p_after_id uuid default null,
  p_limit int default 500)
returns setof crm.money_entries language plpgsql security definer set search_path = '' stable as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return query select * from crm.money_entries
    where occurred_on between p_from and p_to
      and (p_after_on is null or (occurred_on, id) > (p_after_on, p_after_id))
    order by occurred_on, id limit least(greatest(p_limit, 1), 1000);
end $$;

create function public.crm_money_by_month(p_months int default 12)
returns table(month date, currency text, money_in bigint, money_out bigint, net bigint)
language plpgsql security definer set search_path = '' stable as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  -- grouped by currency: amounts in different currencies are never added together
  return query select date_trunc('month', e.occurred_on)::date, e.currency,
    coalesce(sum(amount_cents) filter (where direction='in'),0)::bigint,
    coalesce(sum(amount_cents) filter (where direction='out'),0)::bigint,
    coalesce(sum(amount_cents) filter (where direction='in'),0)::bigint - coalesce(sum(amount_cents) filter (where direction='out'),0)::bigint
  from crm.money_entries e where e.occurred_on >= date_trunc('month', current_date) - make_interval(months => least(p_months, 36) - 1)
  group by 1, 2 order by 1, 2;
end $$;

-- ===== Admin write API (Phase 2/3): each writes an audit row =====
create function public.crm_add_money(p_direction text, p_cents bigint, p_category text, p_on date, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into crm.money_entries(direction, amount_cents, category, occurred_on, source, note)
  values (p_direction, p_cents, p_category, p_on, 'manual', p_note) returning id into v_id;
  insert into crm.audit_log(actor, action, target) values (auth.uid(), 'money_add', 'money_entries:' || v_id);
  return v_id;
end $$;

create function public.crm_set_message_status(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  update crm.messages set status = p_status where id = p_id;
  if not found then raise exception 'message not found' using errcode = 'P0002'; end if;  -- no audit row, no success
  insert into crm.audit_log(actor, action, target, detail) values (auth.uid(), 'message_status', 'messages:' || p_id, jsonb_build_object('status', p_status));
end $$;

-- ===== Grants: admin functions to signed-in users (the is_admin() check inside is the real lock); ingest to service_role only =====
revoke all on function public.crm_ingest_money(text,bigint,text,text,date,text,text,text,text),
  public.crm_ingest_message(text,text,text,text,text), public.crm_ingest_metric(date,text,bigint,text,text),
  public.crm_ingest_log(text,boolean,int,text) from public, anon, authenticated;
grant execute on function public.crm_ingest_money(text,bigint,text,text,date,text,text,text,text),
  public.crm_ingest_message(text,text,text,text,text), public.crm_ingest_metric(date,text,bigint,text,text),
  public.crm_ingest_log(text,boolean,int,text) to service_role;
revoke all on function public.crm_overview(int), public.crm_metric_series(text,int,text), public.crm_list_messages(text,int),
  public.crm_list_money(date,date,date,uuid,int), public.crm_money_by_month(int), public.crm_add_money(text,bigint,text,date,text),
  public.crm_set_message_status(uuid,text) from public, anon;
grant execute on function public.crm_overview(int), public.crm_metric_series(text,int,text), public.crm_list_messages(text,int),
  public.crm_list_money(date,date,date,uuid,int), public.crm_money_by_month(int), public.crm_add_money(text,bigint,text,date,text),
  public.crm_set_message_status(uuid,text) to authenticated;

-- ===== Retention (needs pg_cron; confirm it is available on the free plan first) =====
-- select cron.schedule('crm-audit-prune', '0 4 * * *', $$delete from crm.audit_log where at < now() - interval '2 years'$$);
-- NOTE: the append-only trigger blocks that delete; the prune job needs a SECURITY DEFINER function that disables it for that one statement, or the trigger should allow deletes older than 2 years. Decide at review.
