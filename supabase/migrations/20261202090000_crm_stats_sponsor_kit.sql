-- CRM statistics and the sponsor kit (Phase 1b: the data layer behind the CRM screens).
--
-- Adds, without touching any existing table, policy or function:
--   - crm.traffic_dim_daily: per-day visits and page views by page path, referrer, country, device, browser and
--     operating system (the dimensions Cloudflare Web Analytics lists), plus crm_ingest_traffic_dim (service_role only)
--     for the daily pull to write them. Nothing in the repository runs that pull yet.
--   - Six read functions for the owner: crm_stats_overview, crm_stats_audience, crm_stats_engagement,
--     crm_stats_traffic, crm_stats_messages and crm_sponsor_kit. Their JSON shapes are fixed in
--     src/islands/crm/contract.ts and docs/crm/CONTRACT.md.
--
-- Security model (CLAUDE.md rules 1 and 2, SECURITY.md, D-73, D-163), the same as 20261129093700_crm_schema.sql:
--   - The new table lives in the private crm schema (no grant to any website role, row-level security on, explicit
--     restrictive deny-all policy). All helper functions live in crm and are executable by nobody but their owner.
--   - Each public read function is security definer, pins `set search_path = ''`, revokes execute from public, anon
--     and service_role, grants it to authenticated only, and refuses unless `public.is_admin()` (admins row, aal2 and
--     a verified factor), exactly as the flag and CRM functions do. Bad arguments raise 22023.
--   - Aggregates only: no email, name, account id, IP address or free text in any return value. Page paths are stored
--     without query strings or fragments (the ingest function refuses `?` and `#`), so a token in a link never lands here.
--   - Small-bucket floor of 10 (crm.k_floor()): every list of buckets folds any bucket under 10 into "Other", and an
--     "Other" under 10 absorbs the smallest kept bucket, so a single small group is never shown on its own. The sponsor
--     kit also withholds (value null, suppressed true) any figure about people when fewer than 10 people stand behind it.
--   - Study numbers read only counts from study_events, attempts, adaptive_study_days and adaptive_block_progress,
--     never a row, and the user id never leaves the function.
--
-- Nothing here is applied to any hosted project until Christian approves it.

-- ============================================================================ crm.traffic_dim_daily

create table crm.traffic_dim_daily (
  day        date not null,
  kind       text not null constraint crm_traffic_dim_kind
               check (kind in ('path', 'referer', 'country', 'device', 'browser', 'os')),
  dim        text not null constraint crm_traffic_dim_shape
               check (char_length(dim) between 1 and 200 and dim !~ '[\x01-\x20\x7f?#]' or dim = '(other)'),
  visits     bigint not null constraint crm_traffic_dim_visits_nonneg check (visits >= 0),
  pageviews  bigint not null constraint crm_traffic_dim_pageviews_nonneg check (pageviews >= 0),
  pulled_at  timestamptz not null default now(),
  primary key (day, kind, dim)
);

comment on table crm.traffic_dim_daily is
  'Owner-only daily visit and page-view counts by Cloudflare Web Analytics dimension (path, referer, country, device, browser, os). Counts only. Private crm schema.';

create index crm_traffic_dim_lookup_idx on crm.traffic_dim_daily (kind, day, dim);

alter table crm.traffic_dim_daily enable row level security;

revoke all on table crm.traffic_dim_daily from public, anon, authenticated, service_role;

create policy "no website role reads or writes crm_traffic_dim_daily"
  on crm.traffic_dim_daily as restrictive for all to anon, authenticated
  using (false) with check (false);

-- ============================================================================ ingest (service_role only)

-- Upserts one dimension row for one day. `p_dim` is the page path (starting with "/", no query or fragment), the
-- referrer host (or "(direct)"), a two-character country code, or a short device, browser or operating-system name.
-- The pull sends "(other)" for what it did not list, so shares stay honest when only a top list is fetched.
create function public.crm_ingest_traffic_dim(
  p_day date,
  p_kind text,
  p_dim text,
  p_visits bigint,
  p_pageviews bigint
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dim text;
begin
  if p_day is null or p_day < crm.today() - 800 or p_day > crm.today() + 1 then
    raise exception 'day must be within the last 800 days' using errcode = '22023';
  end if;
  if p_kind is null or p_kind <> all (array['path', 'referer', 'country', 'device', 'browser', 'os']) then
    raise exception 'unknown traffic dimension' using errcode = '22023';
  end if;
  if p_visits is null or p_visits < 0 or p_pageviews is null or p_pageviews < 0 then
    raise exception 'counts must be non-negative' using errcode = '22023';
  end if;
  if p_dim is null then
    raise exception 'dimension value is required' using errcode = '22023';
  end if;

  v_dim := btrim(p_dim);
  if v_dim = '(other)' then
    null;
  elsif p_kind = 'path' then
    if v_dim !~ '^/[A-Za-z0-9._~/%:@!$&''()*+,;=-]*$' or v_dim ~ '^//' or char_length(v_dim) > 200 then
      raise exception 'a page path must start with / and have no query or fragment' using errcode = '22023';
    end if;
  elsif p_kind = 'referer' then
    if v_dim <> '(direct)' and v_dim !~ '^[A-Za-z0-9.-]{1,200}$' then
      raise exception 'a referrer must be a host name or (direct)' using errcode = '22023';
    end if;
  elsif p_kind = 'country' then
    if v_dim !~ '^[A-Z0-9]{2}$' then
      raise exception 'a country must be a two-character code' using errcode = '22023';
    end if;
  elsif v_dim !~ '^[A-Za-z0-9 ._()+-]{1,60}$' then
    raise exception 'invalid dimension value' using errcode = '22023';
  end if;

  insert into crm.traffic_dim_daily (day, kind, dim, visits, pageviews)
  values (p_day, p_kind, v_dim, p_visits, p_pageviews)
  on conflict (day, kind, dim) do update
    set visits = excluded.visits,
        pageviews = excluded.pageviews,
        pulled_at = now();
end;
$$;

comment on function public.crm_ingest_traffic_dim(date, text, text, bigint, bigint) is
  'Upserts one daily Cloudflare Web Analytics dimension row; callable by service_role only.';

revoke execute on function public.crm_ingest_traffic_dim(date, text, text, bigint, bigint)
  from public, anon, authenticated, service_role;
grant execute on function public.crm_ingest_traffic_dim(date, text, text, bigint, bigint) to service_role;

-- ============================================================================ internal helpers (crm schema)

-- The small-bucket floor. One place, so every list and metric uses the same number.
create function crm.k_floor()
returns integer language sql immutable set search_path = ''
as $$ select 10 $$;

-- Today as a UTC day, the way the Cloudflare and Kit pulls and the study records count days (not the session's time zone).
create function crm.today()
returns date
language sql
stable
set search_path = ''
as $$ select (now() at time zone 'UTC')::date $$;

-- This window against the equal window before it. Under 5 percent either way is flat; an earlier 0 with a later
-- value above 0 is "up" with no percentage. src/islands/crm/trend.ts has the same rule.
create function crm.trend(p_cur numeric, p_prev numeric, p_win integer)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_pct numeric;
  v_dir text;
  v_cmp text := 'previous ' || p_win::text || ' days';
begin
  if p_cur is null or p_prev is null or p_win is null or p_cur < 0 or p_prev < 0 then
    return null;
  end if;
  if p_prev = 0 then
    if p_cur = 0 then
      return jsonb_build_object('direction', 'flat', 'pct', 0, 'window_days', p_win, 'compared_to', v_cmp);
    end if;
    return jsonb_build_object('direction', 'up', 'pct', null, 'window_days', p_win, 'compared_to', v_cmp);
  end if;
  v_pct := round((p_cur - p_prev) / p_prev * 100, 1);
  v_dir := case when abs(v_pct) < 5 then 'flat' when v_pct > 0 then 'up' else 'down' end;
  return jsonb_build_object('direction', v_dir, 'pct', v_pct, 'window_days', p_win, 'compared_to', v_cmp);
end;
$$;

-- One Metric. `p_n` is the number of people behind the figure; when it is given and under the floor the value and
-- trend are withheld (suppressed). Leave it null for figures that are not about people, or in owner-only screens.
create function crm.metric(
  p_key text,
  p_label text,
  p_value numeric,
  p_unit text,
  p_meaning text,
  p_source text,
  p_cur numeric default null,
  p_prev numeric default null,
  p_win integer default null,
  p_estimated boolean default false,
  p_n bigint default null
)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_supp boolean := p_n is not null and p_n < crm.k_floor();
begin
  return jsonb_build_object(
    'key', p_key,
    'label', p_label,
    'value', case when v_supp then null else p_value end,
    'unit', p_unit,
    'meaning', p_meaning,
    'trend', case when v_supp then null else crm.trend(p_cur, p_prev, p_win) end,
    'estimated', p_estimated,
    'suppressed', v_supp,
    'source', p_source
  );
end;
$$;

-- Turns [{key,label,value}] into a BucketList: largest first, at most `p_max` named buckets, everything under the floor
-- (and anything beyond the top list, and the pull's "(other)" row) folded into one last "Other" bucket. If "Other"
-- would itself be under the floor it absorbs the smallest named bucket, so one small group never stands alone.
create function crm.bucket_list(p_rows jsonb, p_counts text, p_max integer default 10)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_floor integer := crm.k_floor();
  v_total bigint;
  v_all integer;
  v_kept integer;
  v_other bigint;
  v_buckets jsonb;
begin
  select coalesce(sum(r.value), 0), count(*) into v_total, v_all
  from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb)) as r (key text, label text, value bigint);

  select count(*) into v_kept from (
    select r.value from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb)) as r (key text, label text, value bigint)
    where r.value >= v_floor and r.key not in ('(other)', '__other')
    order by r.value desc, r.key limit p_max
  ) k;

  select v_total - coalesce(sum(k.value), 0) into v_other from (
    select r.value from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb)) as r (key text, label text, value bigint)
    where r.value >= v_floor and r.key not in ('(other)', '__other')
    order by r.value desc, r.key limit v_kept
  ) k;

  if v_all > v_kept and v_other < v_floor and v_kept > 0 then
    v_kept := v_kept - 1;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'key', k.key, 'label', k.label, 'value', k.value,
           'share', case when v_total = 0 then 0 else round(k.value::numeric * 100 / v_total, 1) end
         ) order by k.value desc, k.key), '[]'::jsonb)
  into v_buckets
  from (
    select r.key, r.label, r.value from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb)) as r (key text, label text, value bigint)
    where r.value >= v_floor and r.key not in ('(other)', '__other')
    order by r.value desc, r.key limit v_kept
  ) k;

  select v_total - coalesce(sum((b ->> 'value')::bigint), 0) into v_other from jsonb_array_elements(v_buckets) b;

  if v_all > v_kept then
    v_buckets := v_buckets || jsonb_build_array(jsonb_build_object(
      'key', '__other', 'label', 'Other', 'value', v_other,
      'share', case when v_total = 0 then 0 else round(v_other::numeric * 100 / v_total, 1) end
    ));
  end if;

  return jsonb_build_object('buckets', v_buckets, 'total', v_total, 'folded', v_all - v_kept, 'counts', p_counts);
end;
$$;

-- The window every function reports: the last p_days days ending today (inclusive), against the p_days before.
create function crm.period(p_days integer)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'days', p_days,
    'from', (crm.today() - (p_days - 1))::text,
    'to', crm.today()::text,
    'previous_from', (crm.today() - (2 * p_days - 1))::text,
    'previous_to', (crm.today() - p_days)::text
  )
$$;

-- Who was active on which day (one row each), from the three places study activity is stored. UTC days. The user id
-- never leaves a crm function: callers only count.
create function crm.learner_days()
returns table (user_id uuid, day date)
language sql
stable
set search_path = ''
as $$
  select e.user_id, (e.at at time zone 'UTC')::date from public.study_events e
  union
  select a.user_id, (a.created_at at time zone 'UTC')::date from public.attempts a
  union
  select d.user_id, d.day from public.adaptive_study_days d
$$;

-- Study numbers for one window [p_from, p_to] (days, inclusive). Counts only.
create function crm.engagement_window(p_from date, p_to date)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_active bigint;
  v_active_days bigint;
  v_engaged bigint;
  v_habit bigint;
  v_sessions bigint;
  v_session_learners bigint;
  v_lessons bigint;
  v_answers bigint;
  v_correct bigint;
  v_cohort bigint;
  v_returned bigint;
  v_new bigint;
  v_returning bigint;
begin
  select count(distinct ld.user_id), count(*) into v_active, v_active_days
  from crm.learner_days() ld where ld.day between p_from and p_to;

  select count(*) into v_engaged from (
    select 1 from crm.learner_days() ld where ld.day between p_from and p_to
    group by ld.user_id having count(*) >= 2
  ) s;

  select count(*) into v_habit from (
    select 1 from crm.learner_days() ld where ld.day between p_to - 6 and p_to
    group by ld.user_id having count(*) >= 3
  ) s;

  -- A session is a run of study events with no gap of 30 minutes or more (an estimate: events carry the device clock).
  select coalesce(sum(s.n), 0), count(distinct s.user_id) into v_sessions, v_session_learners from (
    select e.user_id,
           case when lag(e.at) over w is null or e.at - lag(e.at) over w > interval '30 minutes' then 1 else 0 end as n
    from public.study_events e
    where (e.at at time zone 'UTC')::date between p_from and p_to
    window w as (partition by e.user_id order by e.at)
  ) s;

  select count(*) into v_lessons from public.adaptive_block_progress b
  where b.stage = 'complete' and (b.last_activity_at at time zone 'UTC')::date between p_from and p_to;

  select count(*), count(*) filter (where a.correct) into v_answers, v_correct from public.attempts a
  where (a.created_at at time zone 'UTC')::date between p_from and p_to;

  -- Return rate: of learners whose first-ever active day was early enough to leave a week, how many came back later.
  select count(*), count(*) filter (where exists (
           select 1 from crm.learner_days() l where l.user_id = f.user_id and l.day > f.fd and l.day <= p_to))
  into v_cohort, v_returned
  from (select ld.user_id, min(ld.day) as fd from crm.learner_days() ld group by ld.user_id) f
  where f.fd between p_from and p_to - 7;

  select count(*) filter (where f.fd between p_from and p_to),
         count(*) filter (where f.fd < p_from)
  into v_new, v_returning
  from (select ld.user_id, min(ld.day) as fd from crm.learner_days() ld group by ld.user_id) f
  where exists (select 1 from crm.learner_days() l where l.user_id = f.user_id and l.day between p_from and p_to);

  return jsonb_build_object(
    'active', v_active, 'active_days', v_active_days, 'engaged', v_engaged, 'habit', v_habit,
    'sessions', v_sessions, 'session_learners', v_session_learners, 'lessons', v_lessons,
    'answers', v_answers, 'correct', v_correct, 'cohort', v_cohort, 'returned', v_returned,
    'new_learners', v_new, 'returning_learners', v_returning
  );
end;
$$;

-- Launch-list and account counts for the window of p_days days. Counts only.
create function crm.audience_figures(p_days integer)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_from date := crm.today() - (p_days - 1);
  v_pfrom date := crm.today() - (2 * p_days - 1);
  v_launch_total bigint;
  v_launch_start bigint;
  v_launch_new bigint;
  v_launch_prev bigint;
  v_launch_days integer;
  v_acc_total bigint;
  v_acc_start bigint;
  v_acc_new bigint;
  v_acc_prev bigint;
begin
  select m.value into v_launch_total from crm.metric_daily m
  where m.metric = 'launch_signups_total' and m.dim = '' order by m.day desc limit 1;
  select m.value into v_launch_start from crm.metric_daily m
  where m.metric = 'launch_signups_total' and m.dim = '' and m.day < v_from order by m.day desc limit 1;
  select coalesce(sum(m.value) filter (where m.day >= v_from), 0),
         coalesce(sum(m.value) filter (where m.day < v_from), 0),
         count(distinct m.day) filter (where m.day >= v_from)
  into v_launch_new, v_launch_prev, v_launch_days
  from crm.metric_daily m
  where m.metric = 'launch_signups' and m.dim = '' and m.day >= v_pfrom and m.day <= crm.today();

  select count(*),
         count(*) filter (where (p.created_at at time zone 'UTC')::date < v_from),
         count(*) filter (where (p.created_at at time zone 'UTC')::date >= v_from),
         count(*) filter (where (p.created_at at time zone 'UTC')::date >= v_pfrom
                            and (p.created_at at time zone 'UTC')::date < v_from)
  into v_acc_total, v_acc_start, v_acc_new, v_acc_prev
  from public.profiles p;

  return jsonb_build_object(
    'launch_total', v_launch_total, 'launch_start_total', v_launch_start, 'launch_new', v_launch_new,
    'launch_prev', v_launch_prev, 'launch_days_with_data', v_launch_days,
    'accounts_total', v_acc_total, 'accounts_start_total', v_acc_start,
    'accounts_new', v_acc_new, 'accounts_prev', v_acc_prev
  );
end;
$$;

-- Growth in percent from a start total to an end total; null when there is no start or no end to compare.
create function crm.growth_pct(p_end numeric, p_start numeric)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when p_end is null or p_start is null or p_start <= 0 then null
              else round((p_end - p_start) / p_start * 100, 1) end
$$;

-- The "data quality" block shared by the screens: what is covered, how big the sample is, what is estimated.
create function crm.data_quality(p_days integer, p_estimated text[])
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_from date := crm.today() - (p_days - 1);
  v_traffic integer;
  v_launch integer;
  v_pulls jsonb;
  v_learners bigint;
  v_warn jsonb := '[]'::jsonb;
begin
  select count(distinct ld.user_id) into v_learners from crm.learner_days() ld where ld.day between v_from and crm.today();
  select count(distinct m.day) into v_traffic from crm.metric_daily m
  where m.metric = 'visits' and m.dim = '' and m.day between v_from and crm.today();
  select count(distinct m.day) into v_launch from crm.metric_daily m
  where m.metric in ('launch_signups', 'launch_signups_total') and m.dim = '' and m.day between v_from and crm.today();

  select jsonb_build_object(
           'cloudflare', (select max(r.ran_at) from crm.ingest_runs r where r.ok and r.source = 'cloudflare'),
           'kit',        (select max(r.ran_at) from crm.ingest_runs r where r.ok and r.source = 'kit'),
           'supabase',   (select max(r.ran_at) from crm.ingest_runs r where r.ok and r.source = 'supabase'))
  into v_pulls;

  if v_traffic = 0 then
    v_warn := v_warn || to_jsonb('No Cloudflare visit data has been pulled for this period yet, so visits and page views show as 0.'::text);
  end if;
  if v_launch = 0 then
    v_warn := v_warn || to_jsonb('No launch-list counts have been pulled from Kit for this period yet.'::text);
  end if;
  if v_learners = 0 then
    v_warn := v_warn || to_jsonb('No study activity is recorded for this period (public accounts may still be closed).'::text);
  elsif v_learners < crm.k_floor() then
    v_warn := v_warn || to_jsonb('Fewer than 10 learners are behind the study numbers, so small groups are folded together.'::text);
  end if;

  return jsonb_build_object(
    'days_with_traffic_data', v_traffic,
    'days_with_launch_list_data', v_launch,
    'learners_in_window', v_learners,
    'last_pull', v_pulls,
    'estimated', to_jsonb(coalesce(p_estimated, array[]::text[])),
    'warnings', v_warn
  );
end;
$$;

-- Daily series for the last p_days days, zero-filled. `p_rows` is [{day, value}] as jsonb.
create function crm.series(p_days integer, p_rows jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('day', g.d::date::text, 'value', coalesce(r.value, 0)) order by g.d), '[]'::jsonb)
  from generate_series((crm.today() - (p_days - 1))::timestamp, crm.today()::timestamp, interval '1 day') as g (d)
  left join jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb)) as r (day date, value bigint) on r.day = g.d::date
$$;

-- ============================================================================ internal builders

create function crm.stats_traffic(p_days integer)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_from date := crm.today() - (p_days - 1);
  v_pfrom date := crm.today() - (2 * p_days - 1);
  v_pto date := crm.today() - p_days;
  v_visits bigint;
  v_visits_prev bigint;
  v_pv bigint;
  v_pv_prev bigint;
  v_ppv numeric;
  v_ppv_prev numeric;
  v_visit_series jsonb;
  v_pv_series jsonb;
begin
  select coalesce(sum(m.value) filter (where m.metric = 'visits' and m.day >= v_from), 0),
         coalesce(sum(m.value) filter (where m.metric = 'visits' and m.day <= v_pto), 0),
         coalesce(sum(m.value) filter (where m.metric = 'pageviews' and m.day >= v_from), 0),
         coalesce(sum(m.value) filter (where m.metric = 'pageviews' and m.day <= v_pto), 0)
  into v_visits, v_visits_prev, v_pv, v_pv_prev
  from crm.metric_daily m
  where m.metric in ('visits', 'pageviews') and m.dim = '' and m.day between v_pfrom and crm.today();

  v_ppv := case when v_visits > 0 then round(v_pv::numeric / v_visits, 2) end;
  v_ppv_prev := case when v_visits_prev > 0 then round(v_pv_prev::numeric / v_visits_prev, 2) end;

  select crm.series(p_days, coalesce(jsonb_agg(jsonb_build_object('day', m.day, 'value', m.value)), '[]'::jsonb))
  into v_visit_series from crm.metric_daily m
  where m.metric = 'visits' and m.dim = '' and m.day >= v_from;
  select crm.series(p_days, coalesce(jsonb_agg(jsonb_build_object('day', m.day, 'value', m.value)), '[]'::jsonb))
  into v_pv_series from crm.metric_daily m
  where m.metric = 'pageviews' and m.dim = '' and m.day >= v_from;

  return jsonb_build_object(
    'generated_at', now(),
    'period', crm.period(p_days),
    'floor', crm.k_floor(),
    'visits', crm.metric('visits', 'Visits', v_visits, 'count',
      'Times someone arrived from another website or typed the address directly; one visit can include many page views.',
      'cloudflare_web_analytics', v_visits, v_visits_prev, p_days),
    'pageviews', crm.metric('pageviews', 'Page views', v_pv, 'count',
      'Pages loaded, counted as successful HTML responses; one person can load many.',
      'cloudflare_web_analytics', v_pv, v_pv_prev, p_days),
    'pages_per_visit', crm.metric('pages_per_visit', 'Page views per visit', v_ppv, 'ratio',
      'On average how many pages each visit looked at; a rough measure of how engaging the site is.',
      'cloudflare_web_analytics', v_ppv, v_ppv_prev, p_days, true),
    'top_pages', crm.bucket_list((
      select coalesce(jsonb_agg(jsonb_build_object('key', t.dim, 'label', t.dim, 'value', t.n)), '[]'::jsonb)
      from (select d.dim, sum(d.pageviews) as n from crm.traffic_dim_daily d
            where d.kind = 'path' and d.day >= v_from group by d.dim) t), 'page_views'),
    'referrers', crm.bucket_list((
      select coalesce(jsonb_agg(jsonb_build_object('key', t.dim, 'label', t.dim, 'value', t.n)), '[]'::jsonb)
      from (select d.dim, sum(d.visits) as n from crm.traffic_dim_daily d
            where d.kind = 'referer' and d.day >= v_from group by d.dim) t), 'visits'),
    'countries', crm.bucket_list((
      select coalesce(jsonb_agg(jsonb_build_object('key', t.dim, 'label', t.dim, 'value', t.n)), '[]'::jsonb)
      from (select d.dim, sum(d.visits) as n from crm.traffic_dim_daily d
            where d.kind = 'country' and d.day >= v_from group by d.dim) t), 'visits'),
    'devices', crm.bucket_list((
      select coalesce(jsonb_agg(jsonb_build_object('key', t.dim, 'label', t.dim, 'value', t.n)), '[]'::jsonb)
      from (select d.dim, sum(d.visits) as n from crm.traffic_dim_daily d
            where d.kind = 'device' and d.day >= v_from group by d.dim) t), 'visits'),
    'browsers', crm.bucket_list((
      select coalesce(jsonb_agg(jsonb_build_object('key', t.dim, 'label', t.dim, 'value', t.n)), '[]'::jsonb)
      from (select d.dim, sum(d.visits) as n from crm.traffic_dim_daily d
            where d.kind = 'browser' and d.day >= v_from group by d.dim) t), 'visits'),
    'operating_systems', crm.bucket_list((
      select coalesce(jsonb_agg(jsonb_build_object('key', t.dim, 'label', t.dim, 'value', t.n)), '[]'::jsonb)
      from (select d.dim, sum(d.visits) as n from crm.traffic_dim_daily d
            where d.kind = 'os' and d.day >= v_from group by d.dim) t), 'visits'),
    'series', jsonb_build_object('visits', v_visit_series, 'pageviews', v_pv_series),
    'data_quality', crm.data_quality(p_days, array[
      'Page views per visit is an average of two daily totals.',
      'Page, country, device and browser lists add up the daily top lists the pull stored; anything it did not list is counted as Other.'
    ])
  );
end;
$$;

-- Which part of the site a page path belongs to, for sponsor-slot inventory.
create function crm.site_section(p_path text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_path = '/' then 'home'
    when p_path = '/learn' or p_path like '/learn/%' then 'learn'
    when p_path = '/play' or p_path like '/play/%' then 'play'
    when p_path = '/anatomy' or p_path like '/anatomy/%' then 'anatomy'
    else 'other'
  end
$$;

create function crm.stats_audience(p_days integer)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_from date := crm.today() - (p_days - 1);
  v_pfrom date := crm.today() - (2 * p_days - 1);
  v_pto date := crm.today() - p_days;
  v_aud jsonb := crm.audience_figures(p_days);
  v_eng jsonb := crm.engagement_window(crm.today() - (p_days - 1), crm.today());
  v_wau bigint;
  v_wau_prev bigint;
  v_mau bigint;
  v_mau_prev bigint;
  v_weekly jsonb;
  v_launch_new_series jsonb;
  v_launch_total_series jsonb;
  v_acc_series jsonb;
begin
  select count(distinct ld.user_id) filter (where ld.day between crm.today() - 6 and crm.today()),
         count(distinct ld.user_id) filter (where ld.day between crm.today() - 13 and crm.today() - 7),
         count(distinct ld.user_id) filter (where ld.day between crm.today() - 29 and crm.today()),
         count(distinct ld.user_id) filter (where ld.day between crm.today() - 59 and crm.today() - 30)
  into v_wau, v_wau_prev, v_mau, v_mau_prev
  from crm.learner_days() ld where ld.day >= crm.today() - 59;

  -- Weeks (Monday start) with fewer than the floor of learners are left out.
  select coalesce(jsonb_agg(jsonb_build_object('day', w.wk::text, 'value', w.n) order by w.wk), '[]'::jsonb)
  into v_weekly
  from (select date_trunc('week', ld.day)::date as wk, count(distinct ld.user_id) as n
        from crm.learner_days() ld where ld.day between v_from and crm.today()
        group by 1) w
  where w.n >= crm.k_floor();

  select crm.series(p_days, coalesce(jsonb_agg(jsonb_build_object('day', m.day, 'value', m.value)), '[]'::jsonb))
  into v_launch_new_series from crm.metric_daily m
  where m.metric = 'launch_signups' and m.dim = '' and m.day >= v_from;
  select crm.series(p_days, coalesce(jsonb_agg(jsonb_build_object('day', m.day, 'value', m.value)), '[]'::jsonb))
  into v_launch_total_series from crm.metric_daily m
  where m.metric = 'launch_signups_total' and m.dim = '' and m.day >= v_from;
  select crm.series(p_days, coalesce(jsonb_agg(jsonb_build_object('day', s.day, 'value', s.n)), '[]'::jsonb))
  into v_acc_series
  from (select (p.created_at at time zone 'UTC')::date as day, count(*) as n from public.profiles p
        where (p.created_at at time zone 'UTC')::date >= v_from group by 1) s;

  return jsonb_build_object(
    'generated_at', now(),
    'period', crm.period(p_days),
    'floor', crm.k_floor(),
    'launch_list', jsonb_build_object(
      'total', crm.metric('launch_total', 'Launch list', (v_aud ->> 'launch_total')::numeric, 'count',
        'People who asked to hear about the launch. Trend compares with the start of this period.', 'kit',
        (v_aud ->> 'launch_total')::numeric, (v_aud ->> 'launch_start_total')::numeric, p_days),
      'new_in_period', crm.metric('launch_new', 'New on launch list', (v_aud ->> 'launch_new')::numeric, 'count',
        'People who joined the launch list in this period.', 'kit',
        (v_aud ->> 'launch_new')::numeric, (v_aud ->> 'launch_prev')::numeric, p_days),
      'growth_rate', crm.metric('launch_growth_rate', 'Launch list growth',
        crm.growth_pct((v_aud ->> 'launch_total')::numeric, (v_aud ->> 'launch_start_total')::numeric), 'percent',
        'How much bigger the launch list is than at the start of this period.', 'kit'),
      'series_new', v_launch_new_series,
      'series_total', v_launch_total_series
    ),
    'accounts', jsonb_build_object(
      'total', crm.metric('accounts_total', 'Accounts', (v_aud ->> 'accounts_total')::numeric, 'count',
        'Students with an account. Counts only; no names or emails are shown here.', 'accounts',
        (v_aud ->> 'accounts_total')::numeric, (v_aud ->> 'accounts_start_total')::numeric, p_days),
      'new_in_period', crm.metric('accounts_new', 'New accounts', (v_aud ->> 'accounts_new')::numeric, 'count',
        'Accounts created in this period.', 'accounts',
        (v_aud ->> 'accounts_new')::numeric, (v_aud ->> 'accounts_prev')::numeric, p_days),
      'series_new', v_acc_series
    ),
    'learners', jsonb_build_object(
      'weekly_active', crm.metric('wau', 'Weekly active learners', v_wau, 'count',
        'Students who studied on at least one of the last 7 days.', 'study_progress', v_wau, v_wau_prev, 7),
      'monthly_active', crm.metric('mau', 'Monthly active learners', v_mau, 'count',
        'Students who studied on at least one of the last 30 days.', 'study_progress', v_mau, v_mau_prev, 30),
      'new_learners', crm.metric('new_learners', 'New learners', (v_eng ->> 'new_learners')::numeric, 'count',
        'Students whose first ever study day falls in this period.', 'study_progress'),
      'returning_learners', crm.metric('returning_learners', 'Returning learners', (v_eng ->> 'returning_learners')::numeric, 'count',
        'Students who studied in this period and had already studied before it.', 'study_progress'),
      'series_weekly_active', v_weekly
    ),
    'campaigns', crm.bucket_list((
      select coalesce(jsonb_agg(jsonb_build_object('key', substring(t.dim from 7), 'label', substring(t.dim from 7), 'value', t.n)), '[]'::jsonb)
      from (select d.dim, sum(d.visits) as n from crm.traffic_dim_daily d
            where d.kind = 'path' and d.dim ~ '^/from/[a-z0-9-]+$' and d.day >= v_from group by d.dim) t), 'visits'),
    'data_quality', crm.data_quality(p_days, array[
      'Account growth counts accounts that still exist, so deleted accounts make it read a little low.'
    ])
  );
end;
$$;

create function crm.stats_engagement(p_days integer, p_tz text)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_from date := crm.today() - (p_days - 1);
  v_pfrom date := crm.today() - (2 * p_days - 1);
  v_pto date := crm.today() - p_days;
  v_weeks numeric := p_days / 7.0;
  v_c jsonb := crm.engagement_window(crm.today() - (p_days - 1), crm.today());
  v_p jsonb := crm.engagement_window(crm.today() - (2 * p_days - 1), crm.today() - p_days);
  v_adpw numeric;
  v_adpw_prev numeric;
  v_spw numeric;
  v_spw_prev numeric;
  v_rr numeric;
  v_rr_prev numeric;
  v_cr numeric;
  v_cr_prev numeric;
  v_event_learners bigint;
  v_patterns jsonb := null;
begin
  v_adpw := case when (v_c ->> 'active')::bigint > 0
                 then round((v_c ->> 'active_days')::numeric / (v_c ->> 'active')::numeric / v_weeks, 2) end;
  v_adpw_prev := case when (v_p ->> 'active')::bigint > 0
                      then round((v_p ->> 'active_days')::numeric / (v_p ->> 'active')::numeric / v_weeks, 2) end;
  v_spw := case when (v_c ->> 'session_learners')::bigint > 0
                then round((v_c ->> 'sessions')::numeric / (v_c ->> 'session_learners')::numeric / v_weeks, 2) end;
  v_spw_prev := case when (v_p ->> 'session_learners')::bigint > 0
                     then round((v_p ->> 'sessions')::numeric / (v_p ->> 'session_learners')::numeric / v_weeks, 2) end;
  v_rr := case when (v_c ->> 'cohort')::bigint > 0
               then round((v_c ->> 'returned')::numeric * 100 / (v_c ->> 'cohort')::numeric, 1) end;
  v_rr_prev := case when (v_p ->> 'cohort')::bigint > 0
                    then round((v_p ->> 'returned')::numeric * 100 / (v_p ->> 'cohort')::numeric, 1) end;
  v_cr := case when (v_c ->> 'answers')::bigint > 0
               then round((v_c ->> 'correct')::numeric * 100 / (v_c ->> 'answers')::numeric, 1) end;
  v_cr_prev := case when (v_p ->> 'answers')::bigint > 0
                    then round((v_p ->> 'correct')::numeric * 100 / (v_p ->> 'answers')::numeric, 1) end;

  select count(distinct e.user_id) into v_event_learners from public.study_events e
  where (e.at at time zone 'UTC')::date between v_from and crm.today();

  if v_event_learners >= crm.k_floor() then
    select jsonb_build_object(
      'by_weekday', (
        select jsonb_agg(jsonb_build_object(
                 'key', d.n::text,
                 'label', (array['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])[d.n],
                 'share', round(coalesce(w.c, 0)::numeric * 100 / t.total, 1)) order by d.n)
        from generate_series(1, 7) as d (n)
        left join (select extract(isodow from (e.at at time zone p_tz))::int as dow, count(*) as c
                   from public.study_events e
                   where (e.at at time zone 'UTC')::date between v_from and crm.today() group by 1) w on w.dow = d.n
        cross join (select count(*) as total from public.study_events e
                    where (e.at at time zone 'UTC')::date between v_from and crm.today()) t),
      'by_time_block', (
        select jsonb_agg(jsonb_build_object(
                 'key', lpad((b.n * 4)::text, 2, '0') || '-' || lpad(((b.n + 1) * 4)::text, 2, '0'),
                 'label', lpad((b.n * 4)::text, 2, '0') || '-' || lpad(((b.n + 1) * 4)::text, 2, '0'),
                 'share', round(coalesce(w.c, 0)::numeric * 100 / t.total, 1)) order by b.n)
        from generate_series(0, 5) as b (n)
        left join (select floor(extract(hour from (e.at at time zone p_tz)) / 4)::int as blk, count(*) as c
                   from public.study_events e
                   where (e.at at time zone 'UTC')::date between v_from and crm.today() group by 1) w on w.blk = b.n
        cross join (select count(*) as total from public.study_events e
                    where (e.at at time zone 'UTC')::date between v_from and crm.today()) t)
    ) into v_patterns;
  end if;

  return jsonb_build_object(
    'generated_at', now(),
    'period', crm.period(p_days),
    'floor', crm.k_floor(),
    'tz', p_tz,
    'active_learners', crm.metric('active_learners', 'Active learners', (v_c ->> 'active')::numeric, 'count',
      'Students who studied on at least one day in this period.', 'study_progress',
      (v_c ->> 'active')::numeric, (v_p ->> 'active')::numeric, p_days),
    'engaged_learners', crm.metric('engaged_learners', 'Engaged learners', (v_c ->> 'engaged')::numeric, 'count',
      'Students who studied on two or more different days in this period, so more than a one-off visit.', 'study_progress',
      (v_c ->> 'engaged')::numeric, (v_p ->> 'engaged')::numeric, p_days),
    'habit_learners', crm.metric('habit_learners', 'Learners with a habit', (v_c ->> 'habit')::numeric, 'count',
      'Students who studied on 3 or more of the last 7 days.', 'study_progress',
      (v_c ->> 'habit')::numeric, (v_p ->> 'habit')::numeric, p_days),
    'return_rate', crm.metric('return_rate', 'Return rate', v_rr, 'percent',
      'Of students who first studied at least a week before the end of this period, the share who studied again later.',
      'study_progress', v_rr, v_rr_prev, p_days),
    'active_days_per_learner_per_week', crm.metric('active_days', 'Active days per learner per week', v_adpw, 'per_week',
      'How many different days a week the average active student studies. Counts a student for the whole period even if they joined partway, so it can read low.',
      'study_progress', v_adpw, v_adpw_prev, p_days, true),
    'sessions_per_learner_per_week', crm.metric('sessions', 'Sessions per learner per week', v_spw, 'per_week',
      'How many separate sittings a week the average student has. A sitting is a run of study activity with no gap of 30 minutes or more; it is an estimate from device clocks.',
      'study_progress', v_spw, v_spw_prev, p_days, true),
    'lessons_completed', crm.metric('lessons_completed', 'Lessons completed', (v_c ->> 'lessons')::numeric, 'count',
      'Course lessons students finished in this period, by the day of their last activity on the lesson.', 'study_progress',
      (v_c ->> 'lessons')::numeric, (v_p ->> 'lessons')::numeric, p_days, true),
    'answers_checked', crm.metric('answers_checked', 'Answers checked', (v_c ->> 'answers')::numeric, 'count',
      'Practice questions students answered and checked.', 'study_progress',
      (v_c ->> 'answers')::numeric, (v_p ->> 'answers')::numeric, p_days),
    'correct_rate', crm.metric('correct_rate', 'Share answered correctly', v_cr, 'percent',
      'Of all checked answers, the share that were right; a rough sign of how hard the questions are.', 'study_progress',
      v_cr, v_cr_prev, p_days),
    'content_areas', jsonb_build_object(
      'modules', crm.bucket_list((
        select coalesce(jsonb_agg(jsonb_build_object('key', t.module_id, 'label', t.module_id, 'value', t.n)), '[]'::jsonb)
        from (select b.module_id, count(distinct b.user_id) as n from public.adaptive_block_progress b
              where (b.last_activity_at at time zone 'UTC')::date between v_from and crm.today()
              group by b.module_id) t), 'learners'),
      'topics', crm.bucket_list((
        select coalesce(jsonb_agg(jsonb_build_object('key', t.slug, 'label', t.title, 'value', t.n)), '[]'::jsonb)
        from (select c2.slug::text as slug, c2.title, count(distinct e.user_id) as n
              from public.study_events e
              join public.items i on i.id = e.item_id
              join public.concepts c2 on c2.id = i.concept_id and c2.published
              where (e.at at time zone 'UTC')::date between v_from and crm.today()
              group by c2.slug, c2.title) t), 'learners')
    ),
    'patterns', v_patterns,
    'data_quality', crm.data_quality(p_days, array[
      'Sessions per learner are estimated from the times on students'' devices.',
      'Lessons completed is counted by the day of last activity on the lesson.',
      'Times of day use the time zone ' || p_tz || ', not each student''s own.'
    ]),
    'not_captured', to_jsonb(array[
      'Plays of the daily puzzles and other games: they stay in the browser and are never sent to Cueory.',
      'Anatomy lab use: not stored with study progress in the database yet.',
      'Time spent on a lesson page: only time on a single question is recorded.',
      'Which video lessons were watched: the player loads from YouTube only after a tap and Cueory does not see it.'
    ]::text[])
  );
end;
$$;

create function crm.stats_messages()
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_open bigint;
  v_handled bigint;
  v_oldest timestamptz;
  v_w1 bigint;
  v_w0 bigint;
  v_inbox_oldest timestamptz;
begin
  select count(*) filter (where f.status = 'open'),
         count(*) filter (where f.status = 'handled'),
         min(f.created_at) filter (where f.status = 'open'),
         count(*) filter (where f.created_at >= now() - interval '7 days'),
         count(*) filter (where f.created_at < now() - interval '7 days' and f.created_at >= now() - interval '14 days')
  into v_open, v_handled, v_oldest, v_w1, v_w0
  from public.flags f;

  select min(m.received_at) into v_inbox_oldest from crm.messages m where m.status = 'new';

  return jsonb_build_object(
    'generated_at', now(),
    'flags', jsonb_build_object(
      'open', v_open,
      'handled', v_handled,
      'opened_last_7_days', crm.metric('flags_opened_7d', 'Flags opened (7 days)', v_w1, 'count',
        'Reports students sent in the last 7 days through "Flag or comment".', 'flags', v_w1, v_w0, 7),
      'oldest_open_at', v_oldest,
      'oldest_open_age_days', case when v_oldest is null then null else floor(extract(epoch from (now() - v_oldest)) / 86400)::int end,
      'by_status', jsonb_build_array(
        jsonb_build_object('key', 'open', 'count', v_open),
        jsonb_build_object('key', 'handled', 'count', v_handled)),
      'by_reason', (select coalesce(jsonb_agg(jsonb_build_object('key', t.reason, 'count', t.n) order by t.n desc, t.reason), '[]'::jsonb)
                    from (select f.reason, count(*) as n from public.flags f group by f.reason) t),
      'open_by_page', (select coalesce(jsonb_agg(jsonb_build_object('key', t.page, 'count', t.n) order by t.n desc, t.page), '[]'::jsonb)
                       from (select f.page, count(*) as n from public.flags f where f.status = 'open'
                             group by f.page order by n desc, f.page limit 10) t)
    ),
    'inbox', jsonb_build_object(
      'by_status', (select coalesce(jsonb_agg(jsonb_build_object('key', t.status, 'count', t.n) order by t.status), '[]'::jsonb)
                    from (select m.status, count(*) as n from crm.messages m group by m.status) t),
      'by_source', (select coalesce(jsonb_agg(jsonb_build_object('key', t.source, 'count', t.n) order by t.source), '[]'::jsonb)
                    from (select m.source, count(*) as n from crm.messages m group by m.source) t),
      'oldest_new_at', v_inbox_oldest,
      'oldest_new_age_days', case when v_inbox_oldest is null then null
                                  else floor(extract(epoch from (now() - v_inbox_oldest)) / 86400)::int end
    ),
    'links', jsonb_build_object('flags_inbox', '/admin/flags')
  );
end;
$$;

create function crm.stats_overview(p_days integer)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_from date := crm.today() - (p_days - 1);
  v_traf jsonb := crm.stats_traffic(p_days);
  v_aud jsonb := crm.audience_figures(p_days);
  v_c7 jsonb := crm.engagement_window(crm.today() - 6, crm.today());
  v_p7 jsonb := crm.engagement_window(crm.today() - 13, crm.today() - 7);
  v_open bigint;
  v_new_msgs bigint;
  v_launch_series jsonb;
  v_acc_series jsonb;
  v_learner_series jsonb;
  v_flag_series jsonb;
begin
  select count(*) into v_open from public.flags f where f.status = 'open';
  select count(*) into v_new_msgs from crm.messages m where m.status = 'new';

  select crm.series(p_days, coalesce(jsonb_agg(jsonb_build_object('day', m.day, 'value', m.value)), '[]'::jsonb))
  into v_launch_series from crm.metric_daily m
  where m.metric = 'launch_signups' and m.dim = '' and m.day >= v_from;
  select crm.series(p_days, coalesce(jsonb_agg(jsonb_build_object('day', s.day, 'value', s.n)), '[]'::jsonb))
  into v_acc_series
  from (select (p.created_at at time zone 'UTC')::date as day, count(*) as n from public.profiles p
        where (p.created_at at time zone 'UTC')::date >= v_from group by 1) s;
  select crm.series(p_days, coalesce(jsonb_agg(jsonb_build_object('day', s.day, 'value', s.n)), '[]'::jsonb))
  into v_learner_series
  from (select ld.day, count(distinct ld.user_id) as n from crm.learner_days() ld where ld.day >= v_from group by 1) s;
  select crm.series(p_days, coalesce(jsonb_agg(jsonb_build_object('day', s.day, 'value', s.n)), '[]'::jsonb))
  into v_flag_series
  from (select (f2.created_at at time zone 'UTC')::date as day, count(*) as n from public.flags f2
        where (f2.created_at at time zone 'UTC')::date >= v_from group by 1) s;

  return jsonb_build_object(
    'generated_at', now(),
    'period', crm.period(p_days),
    'floor', crm.k_floor(),
    'headline', jsonb_build_array(
      v_traf -> 'visits',
      v_traf -> 'pageviews',
      crm.metric('launch_total', 'Launch list', (v_aud ->> 'launch_total')::numeric, 'count',
        'People who asked to hear about the launch.', 'kit',
        (v_aud ->> 'launch_total')::numeric, (v_aud ->> 'launch_start_total')::numeric, p_days),
      crm.metric('launch_new', 'New on launch list', (v_aud ->> 'launch_new')::numeric, 'count',
        'People who joined the launch list in this period.', 'kit',
        (v_aud ->> 'launch_new')::numeric, (v_aud ->> 'launch_prev')::numeric, p_days),
      crm.metric('accounts_total', 'Accounts', (v_aud ->> 'accounts_total')::numeric, 'count',
        'Students with an account.', 'accounts',
        (v_aud ->> 'accounts_total')::numeric, (v_aud ->> 'accounts_start_total')::numeric, p_days),
      crm.metric('accounts_new', 'New accounts', (v_aud ->> 'accounts_new')::numeric, 'count',
        'Accounts created in this period.', 'accounts',
        (v_aud ->> 'accounts_new')::numeric, (v_aud ->> 'accounts_prev')::numeric, p_days),
      crm.metric('active_learners_7d', 'Active learners (7 days)', (v_c7 ->> 'active')::numeric, 'count',
        'Students who studied on at least one of the last 7 days.', 'study_progress',
        (v_c7 ->> 'active')::numeric, (v_p7 ->> 'active')::numeric, 7),
      crm.metric('open_flags', 'Open flags', v_open, 'count',
        'Reports from students that still need a look.', 'flags'),
      crm.metric('new_messages', 'New messages', v_new_msgs, 'count',
        'Messages in the CRM inbox that nobody has marked read yet.', 'crm_messages')
    ),
    'money_this_month', coalesce((
      select jsonb_agg(jsonb_build_object('currency', m.currency, 'in', m.money_in, 'out', m.money_out,
                                         'net', m.money_in - m.money_out) order by m.currency)
      from (select e.currency,
                   coalesce(sum(e.amount_cents) filter (where e.direction = 'in'), 0)::bigint as money_in,
                   coalesce(sum(e.amount_cents) filter (where e.direction = 'out'), 0)::bigint as money_out
            from crm.money_entries e
            where e.occurred_on >= date_trunc('month', crm.today())::date
              and e.occurred_on < (date_trunc('month', crm.today()) + interval '1 month')::date
            group by e.currency) m
    ), '[]'::jsonb),
    'series', jsonb_build_object(
      'visits', v_traf -> 'series' -> 'visits',
      'pageviews', v_traf -> 'series' -> 'pageviews',
      'launch_signups', v_launch_series,
      'accounts_new', v_acc_series,
      'active_learners', v_learner_series,
      'flags_opened', v_flag_series
    ),
    'data_quality', crm.data_quality(p_days, array[]::text[])
  );
end;
$$;

-- The sponsor kit: the aggregate numbers an advertiser or partner asks for. Every figure about people is withheld when
-- fewer than the floor stand behind it, every list folds small buckets, and nothing here is a row about one person.
create function crm.sponsor_kit(p_days integer)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_from date := crm.today() - (p_days - 1);
  v_t jsonb := crm.stats_traffic(p_days);
  v_aud jsonb := crm.audience_figures(p_days);
  v_c jsonb := crm.engagement_window(crm.today() - (p_days - 1), crm.today());
  v_p jsonb := crm.engagement_window(crm.today() - (2 * p_days - 1), crm.today() - p_days);
  v_e jsonb := crm.stats_engagement(p_days, 'America/Phoenix');
  v_weeks numeric := p_days / 7.0;
  v_accounts bigint := coalesce((v_aud ->> 'accounts_total')::bigint, 0);
  v_launch bigint := coalesce((v_aud ->> 'launch_total')::bigint, 0);
  v_active bigint := (v_c ->> 'active')::bigint;
  v_spw numeric;
  v_spw_prev numeric;
  v_rr numeric;
  v_rr_prev numeric;
  v_sections jsonb;
  v_game_pv bigint;
  v_game_days integer;
  v_dq jsonb;
  v_window text := p_days::text || ' days';
begin
  v_spw := case when (v_c ->> 'session_learners')::bigint > 0
                then round((v_c ->> 'sessions')::numeric / (v_c ->> 'session_learners')::numeric / v_weeks, 2) end;
  v_spw_prev := case when (v_p ->> 'session_learners')::bigint > 0
                     then round((v_p ->> 'sessions')::numeric / (v_p ->> 'session_learners')::numeric / v_weeks, 2) end;
  v_rr := case when (v_c ->> 'cohort')::bigint > 0
               then round((v_c ->> 'returned')::numeric * 100 / (v_c ->> 'cohort')::numeric, 1) end;
  v_rr_prev := case when (v_p ->> 'cohort')::bigint > 0
                    then round((v_p ->> 'returned')::numeric * 100 / (v_p ->> 'cohort')::numeric, 1) end;

  v_sections := crm.bucket_list((
    select coalesce(jsonb_agg(jsonb_build_object(
             'key', t.sec,
             'label', case t.sec when 'home' then 'Home page' when 'learn' then 'Learn' when 'play' then 'Games'
                                 when 'anatomy' then 'Anatomy lab' else 'Other pages' end,
             'value', t.n)), '[]'::jsonb)
    from (select crm.site_section(d.dim) as sec, sum(d.pageviews) as n from crm.traffic_dim_daily d
          where d.kind = 'path' and d.day >= v_from group by 1) t), 'page_views');

  select coalesce(sum(d.pageviews), 0), count(distinct d.day) into v_game_pv, v_game_days
  from crm.traffic_dim_daily d
  where d.kind = 'path' and d.day >= v_from and crm.site_section(d.dim) = 'play';

  v_dq := crm.data_quality(p_days, array[
    'Page views per visit and the game page view figures come from daily top lists, so they can miss small pages.',
    'Account growth counts accounts that still exist, so deleted accounts make it read a little low.',
    'Sessions per learner are estimated from the times on students'' devices.',
    'Game page views stand in for game plays: plays themselves are not sent to Cueory.'
  ]);
  if (v_dq ->> 'learners_in_window')::bigint between 1 and crm.k_floor() - 1 then
    v_dq := jsonb_set(v_dq, '{learners_in_window}', 'null'::jsonb);
  end if;

  return jsonb_build_object(
    'generated_at', now(),
    'period', crm.period(p_days),
    'floor', crm.k_floor(),
    'privacy', jsonb_build_object(
      'floor', crm.k_floor(),
      'method', 'Only totals, shares and trends are shown. Any group with fewer than 10 people or visits is folded into Other, a figure about people is withheld when fewer than 10 people stand behind it, and no name, email, account or address is ever included.'
    ),
    'audience', jsonb_build_object(
      'accounts_total', crm.metric('accounts_total', 'Accounts', (v_aud ->> 'accounts_total')::numeric, 'count',
        'Students with a Cueory account.', 'accounts',
        (v_aud ->> 'accounts_total')::numeric, (v_aud ->> 'accounts_start_total')::numeric, p_days, false, v_accounts),
      'accounts_growth_rate', crm.metric('accounts_growth_rate', 'Account growth (' || v_window || ')',
        crm.growth_pct((v_aud ->> 'accounts_total')::numeric, (v_aud ->> 'accounts_start_total')::numeric), 'percent',
        'How much bigger the student base is than ' || v_window || ' ago.', 'accounts',
        null, null, null, true, v_accounts),
      'launch_list_total', crm.metric('launch_list_total', 'Launch list', (v_aud ->> 'launch_total')::numeric, 'count',
        'People who asked by email to hear about the launch and updates.', 'kit',
        (v_aud ->> 'launch_total')::numeric, (v_aud ->> 'launch_start_total')::numeric, p_days, false, v_launch),
      'launch_list_growth_rate', crm.metric('launch_list_growth_rate', 'Launch list growth (' || v_window || ')',
        crm.growth_pct((v_aud ->> 'launch_total')::numeric, (v_aud ->> 'launch_start_total')::numeric), 'percent',
        'How much bigger the email list is than ' || v_window || ' ago.', 'kit',
        null, null, null, false, v_launch)
    ),
    'traffic', jsonb_build_object(
      'visits', crm.metric('visits', 'Visits (last ' || v_window || ')', (v_t -> 'visits' ->> 'value')::numeric, 'count',
        'How many times people arrived at Cueory from another website or by typing the address, as Cloudflare Web Analytics counts a visit. Not the same as people.',
        'cloudflare_web_analytics',
        (v_t -> 'visits' ->> 'value')::numeric, (select coalesce(sum(m.value), 0) from crm.metric_daily m
          where m.metric = 'visits' and m.dim = '' and m.day between crm.today() - (2 * p_days - 1) and crm.today() - p_days), p_days),
      'page_views', crm.metric('page_views', 'Page views (last ' || v_window || ')', (v_t -> 'pageviews' ->> 'value')::numeric, 'count',
        'How many pages were loaded; the number that matters for how often an ad or sponsor message would be seen.',
        'cloudflare_web_analytics',
        (v_t -> 'pageviews' ->> 'value')::numeric, (select coalesce(sum(m.value), 0) from crm.metric_daily m
          where m.metric = 'pageviews' and m.dim = '' and m.day between crm.today() - (2 * p_days - 1) and crm.today() - p_days), p_days),
      'unique_visitors', jsonb_build_object(
        'available', false,
        'reason', 'Cloudflare Web Analytics does not count unique visitors (it does not follow individual people), so Cueory does not report one.')
    ),
    'learners', jsonb_build_object(
      'active_learners', crm.metric('active_learners', 'Active learners', v_active, 'count',
        'Students who studied on at least one day in this period.', 'study_progress',
        v_active, (v_p ->> 'active')::numeric, p_days, false, v_active),
      'engaged_learners', crm.metric('engaged_learners', 'Engaged learners', (v_c ->> 'engaged')::numeric, 'count',
        'Students who studied on two or more different days in this period, so more than a one-off visit.', 'study_progress',
        (v_c ->> 'engaged')::numeric, (v_p ->> 'engaged')::numeric, p_days, false, v_active),
      'sessions_per_learner_per_week', crm.metric('sessions', 'Sessions per learner per week', v_spw, 'per_week',
        'How many separate sittings a week the average active student has (a sitting ends after 30 minutes without activity).',
        'study_progress', v_spw, v_spw_prev, p_days, true, (v_c ->> 'session_learners')::bigint),
      'return_rate', crm.metric('return_rate', 'Return rate', v_rr, 'percent',
        'Of students who first studied at least a week before the end of this period, the share who came back and studied again.',
        'study_progress', v_rr, v_rr_prev, p_days, false, (v_c ->> 'cohort')::bigint)
    ),
    'content_areas', jsonb_build_object(
      'study_modules', v_e -> 'content_areas' -> 'modules',
      'site_sections', v_sections
    ),
    'geography', v_t -> 'countries',
    'devices', v_t -> 'devices',
    'inventory', jsonb_build_object(
      'groups', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'key', b ->> 'key', 'label', b ->> 'label', 'page_views', (b ->> 'value')::bigint,
                 'page_views_per_day', round((b ->> 'value')::numeric / p_days, 1)) order by ord)
        from jsonb_array_elements(v_sections -> 'buckets') with ordinality as x (b, ord)), '[]'::jsonb),
      'game_page_views_per_day', crm.metric('game_page_views_per_day', 'Game page views per day',
        case when v_game_days > 0 then round(v_game_pv::numeric / p_days, 1) end, 'per_day',
        'How often the daily game pages are opened each day, on average. Game plays are not sent to Cueory, so this stands in for plays.',
        'cloudflare_web_analytics', null, null, null, true)
    ),
    'definitions', jsonb_build_array(
      jsonb_build_object('term', 'Visits',
        'text', 'A page view that originated from a different website or direct link. Cloudflare checks where the HTTP referer does not match the hostname. One visit can consist of multiple page views.',
        'source', 'https://developers.cloudflare.com/web-analytics/data-metrics/high-level-metrics/'),
      jsonb_build_object('term', 'Page views',
        'text', 'A successful HTTP response with a content-type of HTML.',
        'source', 'https://developers.cloudflare.com/web-analytics/data-metrics/high-level-metrics/'),
      jsonb_build_object('term', 'Active learner',
        'text', 'A student with a Cueory account who answered a question, studied a card or worked in a course lesson on at least one day in the period.',
        'source', 'Cueory'),
      jsonb_build_object('term', 'Engaged learner',
        'text', 'An active learner who studied on two or more different days in the period.',
        'source', 'Cueory'),
      jsonb_build_object('term', 'Return rate',
        'text', 'Of learners whose first study day was at least 7 days before the end of the period, the share who studied again on a later day.',
        'source', 'Cueory')
    ),
    'data_quality', v_dq,
    'not_captured', to_jsonb(array[
      'Unique visitors: Cloudflare Web Analytics does not provide it.',
      'Plays of the daily puzzles and other games: they stay in the browser and are never sent to Cueory.',
      'Anatomy lab use and video lesson views.',
      'Where launch-list sign-ups came from (the Kit form does not carry the campaign link they used).',
      'Time on site.',
      'Students'' year, school or region: Cueory does not ask, by design.'
    ]::text[])
  );
end;
$$;

-- ============================================================================ public read functions (owner only)

create function public.crm_stats_overview(p_days integer default 30)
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
  if crm_stats_overview.p_days is null or crm_stats_overview.p_days <> all (array[30, 90]) then
    raise exception 'days must be 30 or 90' using errcode = '22023';
  end if;
  return crm.stats_overview(crm_stats_overview.p_days);
end;
$$;

create function public.crm_stats_audience(p_days integer default 30)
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
  if crm_stats_audience.p_days is null or crm_stats_audience.p_days not between 7 and 365 then
    raise exception 'days must be between 7 and 365' using errcode = '22023';
  end if;
  return crm.stats_audience(crm_stats_audience.p_days);
end;
$$;

create function public.crm_stats_engagement(p_days integer default 30, p_tz text default 'America/Phoenix')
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
  if crm_stats_engagement.p_days is null or crm_stats_engagement.p_days not between 7 and 180 then
    raise exception 'days must be between 7 and 180' using errcode = '22023';
  end if;
  if crm_stats_engagement.p_tz is null or char_length(crm_stats_engagement.p_tz) > 64
     or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = crm_stats_engagement.p_tz) then
    raise exception 'unknown time zone' using errcode = '22023';
  end if;
  return crm.stats_engagement(crm_stats_engagement.p_days, crm_stats_engagement.p_tz);
end;
$$;

create function public.crm_stats_traffic(p_days integer default 30)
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
  if crm_stats_traffic.p_days is null or crm_stats_traffic.p_days not between 1 and 365 then
    raise exception 'days must be between 1 and 365' using errcode = '22023';
  end if;
  return crm.stats_traffic(crm_stats_traffic.p_days);
end;
$$;

create function public.crm_stats_messages()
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
  return crm.stats_messages();
end;
$$;

create function public.crm_sponsor_kit(p_days integer default 30)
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
  if crm_sponsor_kit.p_days is null or crm_sponsor_kit.p_days <> all (array[30, 90]) then
    raise exception 'days must be 30 or 90' using errcode = '22023';
  end if;
  return crm.sponsor_kit(crm_sponsor_kit.p_days);
end;
$$;

comment on function public.crm_stats_overview(integer) is 'Owner-only CRM overview headline numbers and 30/90-day series; admin with two-factor only.';
comment on function public.crm_stats_audience(integer) is 'Owner-only CRM audience and growth counts; admin with two-factor only.';
comment on function public.crm_stats_engagement(integer, text) is 'Owner-only CRM study engagement aggregates; small groups folded; admin with two-factor only.';
comment on function public.crm_stats_traffic(integer) is 'Owner-only CRM traffic aggregates from Cloudflare Web Analytics pulls; admin with two-factor only.';
comment on function public.crm_stats_messages() is 'Owner-only CRM counts of flags and inbox messages with ages; admin with two-factor only.';
comment on function public.crm_sponsor_kit(integer) is 'Owner-only sponsor and partner kit: aggregate, privacy-safe audience numbers with a 10-person floor; admin with two-factor only.';

revoke execute on function public.crm_stats_overview(integer) from public, anon, authenticated, service_role;
revoke execute on function public.crm_stats_audience(integer) from public, anon, authenticated, service_role;
revoke execute on function public.crm_stats_engagement(integer, text) from public, anon, authenticated, service_role;
revoke execute on function public.crm_stats_traffic(integer) from public, anon, authenticated, service_role;
revoke execute on function public.crm_stats_messages() from public, anon, authenticated, service_role;
revoke execute on function public.crm_sponsor_kit(integer) from public, anon, authenticated, service_role;
grant execute on function public.crm_stats_overview(integer) to authenticated;
grant execute on function public.crm_stats_audience(integer) to authenticated;
grant execute on function public.crm_stats_engagement(integer, text) to authenticated;
grant execute on function public.crm_stats_traffic(integer) to authenticated;
grant execute on function public.crm_stats_messages() to authenticated;
grant execute on function public.crm_sponsor_kit(integer) to authenticated;

-- ============================================================================ lock every helper in crm

revoke execute on function crm.k_floor() from public, anon, authenticated, service_role;
revoke execute on function crm.today() from public, anon, authenticated, service_role;
revoke execute on function crm.trend(numeric, numeric, integer) from public, anon, authenticated, service_role;
revoke execute on function crm.metric(text, text, numeric, text, text, text, numeric, numeric, integer, boolean, bigint)
  from public, anon, authenticated, service_role;
revoke execute on function crm.bucket_list(jsonb, text, integer) from public, anon, authenticated, service_role;
revoke execute on function crm.period(integer) from public, anon, authenticated, service_role;
revoke execute on function crm.learner_days() from public, anon, authenticated, service_role;
revoke execute on function crm.engagement_window(date, date) from public, anon, authenticated, service_role;
revoke execute on function crm.audience_figures(integer) from public, anon, authenticated, service_role;
revoke execute on function crm.growth_pct(numeric, numeric) from public, anon, authenticated, service_role;
revoke execute on function crm.data_quality(integer, text[]) from public, anon, authenticated, service_role;
revoke execute on function crm.series(integer, jsonb) from public, anon, authenticated, service_role;
revoke execute on function crm.site_section(text) from public, anon, authenticated, service_role;
revoke execute on function crm.stats_traffic(integer) from public, anon, authenticated, service_role;
revoke execute on function crm.stats_audience(integer) from public, anon, authenticated, service_role;
revoke execute on function crm.stats_engagement(integer, text) from public, anon, authenticated, service_role;
revoke execute on function crm.stats_messages() from public, anon, authenticated, service_role;
revoke execute on function crm.stats_overview(integer) from public, anon, authenticated, service_role;
revoke execute on function crm.sponsor_kit(integer) from public, anon, authenticated, service_role;
