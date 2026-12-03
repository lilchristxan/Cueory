# CRM data contract (database to screens)

Branch `task-crm/data-contract`. Types: `src/islands/crm/contract.ts`. Sample answers for screens and tests:
`src/islands/crm/sample.ts` (invented numbers, no real data).

## Changes

- 2026-12-02 (before any screen used it): `InventoryGroup.key` is a plain string (it can be `__other`);
  `DataQuality.learners_in_window` may be `null` in the sponsor kit while 1 to 9 learners stand behind it; figures about
  people are withheld (`suppressed: true`) only in `crm_sponsor_kit`, the owner screens show exact counts.

Names below are otherwise stable. Any rename or removed field is listed here first.

## Rules that hold for every function

- Called with `supabase.rpc('<name>', args)`, signed in. Each one starts with `public.is_admin()` (admin row plus
  two-factor) and raises `42501` otherwise; a bad argument raises `22023` (HTTP 400). Handle both like
  `src/islands/adminflagsrpc.ts` does.
- Aggregates only. No email, name, account id, IP address or free text is ever in an answer.
- **Small-bucket floor: 10** (`K_ANONYMITY_FLOOR`). In every list, a bucket that fewer than 10 learners, visits or page
  views stand behind is added into the last bucket `__other` ("Other") and counted in `folded`. If "Other" would itself be
  under 10 it also absorbs the smallest named bucket, so one small group never shows alone. At most 10 named buckets
  are returned. In `crm_sponsor_kit` a figure about people with fewer than 10 people behind it comes back with
  `value: null` and `suppressed: true` (and no trend). Weekly learner points under 10 and the weekday/time-of-day
  `patterns` (under 10 learners) are left out. The flag and inbox counts in `crm_stats_messages` are the owner's own
  inbox, so the floor does not apply there.
- Every number is a `Metric`: `value`, `unit`, a plain `meaning` sentence, a `trend`, `estimated` and `suppressed`.
  `trend` is `{ direction: 'up' | 'down' | 'flat', pct, window_days, compared_to }`: this window against the equal-length
  window just before it. Under 5 percent either way is `flat`. If the earlier window was 0 and this one is not, it is
  `up` with `pct: null`. `src/islands/crm/trend.ts` has the same rule for the screens.
- Show `data_quality.warnings` and `estimated` to the owner. Zero is not the same as "not pulled yet": check
  `data_quality.last_pull` and `days_with_traffic_data`.
- Dates are ISO `YYYY-MM-DD`; times are ISO UTC. Money is whole cents and never mixed across currencies.

## Headline keys

`crm_stats_overview.headline` is an ordered list of `Metric` with these `key`s: `visits`, `pageviews`, `launch_total`,
`launch_new`, `accounts_total`, `accounts_new`, `active_learners_7d`, `open_flags`, `new_messages`. For a total (launch
list, accounts) the trend compares today's total with the total at the start of the window.

## Functions

| Function | Arguments | Returns |
| --- | --- | --- |
| `crm_stats_overview` | `p_days` 30 or 90 (default 30) | `StatsOverview` |
| `crm_stats_audience` | `p_days` 7 to 365 (default 30) | `StatsAudience` |
| `crm_stats_engagement` | `p_days` 7 to 180 (default 30), `p_tz` a time zone name (default `America/Phoenix`) | `StatsEngagement` |
| `crm_stats_traffic` | `p_days` 1 to 365 (default 30) | `StatsTraffic` |
| `crm_stats_messages` | none | `StatsMessages` |
| `crm_sponsor_kit` | `p_days` 30 or 90 (default 30) | `SponsorKit` |
| `crm_money_by_month` (existing) | `p_months` 1 to 36 | `MoneyMonthRow[]` |

Flag review is not duplicated: `crm_stats_messages` gives counts, and the screen links to `/admin/flags`
(`admin_list_flags`, `admin_mark_flag_handled`, `admin_reopen_flag`). Existing `crm_overview`, `crm_metric_series`,
`crm_list_messages`, `crm_list_money`, `crm_add_money`, `crm_set_message_status` are unchanged.

## Where each number comes from (verified in the repository)

| Source | What it gives | Status |
| --- | --- | --- |
| `crm.metric_daily` metrics `visits`, `pageviews` (Cloudflare), `launch_signups`, `launch_signups_total` (Kit) | traffic and launch-list totals | table exists; **nothing writes it yet** (no pull job is in the repository) |
| `crm.traffic_dim_daily` (new, this branch) | per-day visits and page views by page path, referrer, country, device, browser, operating system | table and ingest function added here; **no pull job yet** |
| `public.profiles` | account counts and sign-up days (counts only, D-163) | live; zero while public accounts are closed |
| `public.study_events`, `public.attempts`, `public.adaptive_block_progress`, `public.adaptive_study_days`, `public.items` and `public.concepts` | study activity | live once accounts open |
| `public.flags`, `crm.messages` | message counts | live |

## Not captured yet

Listed in full, with the smallest privacy-safe step to capture each, in `docs/crm/SPONSOR-METRICS.md`. Short version:
unique visitors (Cloudflare Web Analytics has no such number), game, daily-puzzle and anatomy-lab plays (they stay in
the browser, `/privacy` says so), sign-ups by source, time on site, anything by age or region of the student.
