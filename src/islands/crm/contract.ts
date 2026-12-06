/**
 * The CRM data contract (task-crm/data-contract). Types for the JSON that each CRM statistics function in the
 * database returns, so the screens and the database agree. Prose and rules: docs/crm/CONTRACT.md.
 *
 * Every function below is `security definer`, starts with `public.is_admin()` (admin row plus two-factor) and returns
 * aggregate numbers only: no emails, names, account ids or IP addresses. Call each one with the supabase-js `rpc()`
 * call, as src/islands/adminflagsrpc.ts does for the flag functions.
 *
 * Names in this file are stable. Any change is listed under "Changes" at the top of docs/crm/CONTRACT.md.
 */

/** No bucket with fewer than this many people (or, for page and visit counts, visits) is ever returned: it is folded into "other". */
export const K_ANONYMITY_FLOOR = 10;

/** Under this many percent of change a trend is "flat". The database applies the same rule (crm.trend). */
export const TREND_FLAT_BAND_PCT = 5;

/** The key of the bucket that holds every folded small bucket. */
export const OTHER_BUCKET_KEY = '__other';

export type TrendDirection = 'up' | 'down' | 'flat';

export interface Trend {
  direction: TrendDirection;
  /** Percent change against the comparison window, one decimal. null when the earlier window was 0 and this one is not. */
  pct: number | null;
  /** Length in days of both windows. */
  window_days: number;
  /** Plain words, e.g. "previous 30 days". */
  compared_to: string;
}

export type MetricUnit = 'count' | 'percent' | 'per_week' | 'per_day' | 'ratio';

/** Where the number comes from, so a screen can say so. */
export type MetricSource =
  | 'cloudflare_web_analytics'
  | 'kit'
  | 'accounts'
  | 'study_progress'
  | 'flags'
  | 'crm_messages'
  | 'derived';

export interface Metric {
  key: string;
  label: string;
  /** null when suppressed (too few people) or when there is no data yet. */
  value: number | null;
  unit: MetricUnit;
  /** One plain sentence: what the number means and what it does not. */
  meaning: string;
  /** null when there is nothing to compare, or when suppressed. */
  trend: Trend | null;
  /** True when the number is an estimate, not a direct count. */
  estimated: boolean;
  /**
   * True when the value was withheld because fewer than K_ANONYMITY_FLOOR people stand behind it. Only the sponsor kit
   * withholds figures; the owner screens show exact counts (the owner can see the same counts in Supabase) but still
   * fold small buckets in every list.
   */
  suppressed: boolean;
  source: MetricSource;
}

export interface Bucket {
  key: string;
  label: string;
  value: number;
  /** Percent of the list total, 0 to 100, one decimal. */
  share: number;
}

export interface BucketList {
  /** Largest first; the folded "other" bucket (key OTHER_BUCKET_KEY) is always last. */
  buckets: Bucket[];
  total: number;
  /** How many small buckets were folded into "other". */
  folded: number;
  /** What a value counts: "visits", "page views" or "learners". */
  counts: 'visits' | 'page_views' | 'learners';
}

export interface SeriesPoint {
  /** ISO date, YYYY-MM-DD. */
  day: string;
  value: number;
}

export interface Period {
  days: number;
  /** First and last day of this window (ISO dates, inclusive). */
  from: string;
  to: string;
  previous_from: string;
  previous_to: string;
}

export interface DataQuality {
  /** Days in the window that actually have a stored value for the source. */
  days_with_traffic_data: number;
  days_with_launch_list_data: number;
  /**
   * Distinct learners behind the study numbers (sample size). 0 while public accounts are closed. In the sponsor kit
   * only, null while 1 to 9 learners stand behind it (under the floor).
   */
  learners_in_window: number | null;
  /** Last successful pull per source, ISO time, null if it never ran. */
  last_pull: Record<'cloudflare' | 'kit' | 'supabase', string | null>;
  /** Plain-language list of what in this answer is estimated. */
  estimated: string[];
  /** Plain-language warnings, e.g. "No Cloudflare data has been pulled yet". */
  warnings: string[];
}

/** Shared top of every answer. */
export interface Envelope {
  generated_at: string;
  period: Period;
  floor: number;
}

// ---------------------------------------------------------------------------------------------- crm_stats_overview

export type OverviewSeriesKey =
  | 'visits'
  | 'pageviews'
  | 'launch_signups'
  | 'accounts_new'
  | 'active_learners'
  | 'flags_opened';

export interface MoneyThisMonth {
  currency: string;
  /** Whole cents. */
  in: number;
  out: number;
  net: number;
}

/** `crm_stats_overview(p_days integer default 30)`. p_days must be 30 or 90. */
export interface StatsOverview extends Envelope {
  headline: Metric[];
  money_this_month: MoneyThisMonth[];
  series: Record<OverviewSeriesKey, SeriesPoint[]>;
  data_quality: DataQuality;
}

// ---------------------------------------------------------------------------------------------- crm_stats_audience

/** `crm_stats_audience(p_days integer default 30)`. p_days 7 to 365. */
export interface StatsAudience extends Envelope {
  launch_list: {
    total: Metric;
    new_in_period: Metric;
    growth_rate: Metric;
    series_new: SeriesPoint[];
    series_total: SeriesPoint[];
  };
  accounts: {
    total: Metric;
    new_in_period: Metric;
    series_new: SeriesPoint[];
  };
  learners: {
    weekly_active: Metric;
    monthly_active: Metric;
    new_learners: Metric;
    returning_learners: Metric;
    /** Weekly active learners, one point per ISO week start (Monday). */
    series_weekly_active: SeriesPoint[];
  };
  /** Visits through `/from/<source>` campaign links. */
  campaigns: BucketList;
  data_quality: DataQuality;
}

// -------------------------------------------------------------------------------------------- crm_stats_engagement

export interface PatternBucket {
  key: string;
  label: string;
  /** Percent of study activity, 0 to 100, one decimal. */
  share: number;
}

/** `crm_stats_engagement(p_days integer default 30, p_tz text default 'America/Phoenix')`. p_days 7 to 180. */
export interface StatsEngagement extends Envelope {
  tz: string;
  active_learners: Metric;
  /** Learners active on two or more different days in the window. */
  engaged_learners: Metric;
  /** Learners active on 3 or more of the last 7 days. */
  habit_learners: Metric;
  return_rate: Metric;
  active_days_per_learner_per_week: Metric;
  sessions_per_learner_per_week: Metric;
  lessons_completed: Metric;
  answers_checked: Metric;
  correct_rate: Metric;
  content_areas: {
    /** Adaptive course modules (ids like M05), by learners who worked in them. */
    modules: BucketList;
    /** Question topics (published concepts), by learners who studied them. */
    topics: BucketList;
  };
  /** null when fewer than K_ANONYMITY_FLOOR learners stand behind the window. */
  patterns: { by_weekday: PatternBucket[]; by_time_block: PatternBucket[] } | null;
  data_quality: DataQuality;
  /** What learners do on Cueory that the database does not see. See docs/crm/SPONSOR-METRICS.md. */
  not_captured: string[];
}

// ------------------------------------------------------------------------------------------------ crm_stats_traffic

/** `crm_stats_traffic(p_days integer default 30)`. p_days 1 to 365. */
export interface StatsTraffic extends Envelope {
  visits: Metric;
  pageviews: Metric;
  /** Page views divided by visits. */
  pages_per_visit: Metric;
  top_pages: BucketList;
  referrers: BucketList;
  countries: BucketList;
  devices: BucketList;
  browsers: BucketList;
  operating_systems: BucketList;
  series: { visits: SeriesPoint[]; pageviews: SeriesPoint[] };
  data_quality: DataQuality;
}

// ----------------------------------------------------------------------------------------------- crm_stats_messages

export interface CountByKey {
  key: string;
  count: number;
}

/**
 * `crm_stats_messages()`. Counts only; the flag review itself stays in the existing flag inbox
 * (`admin_list_flags`, `admin_mark_flag_handled`, `admin_reopen_flag`, src/islands/AdminFlags.tsx). The small-bucket
 * floor does not apply here: these are counts of the owner's own inbox, not an audience.
 */
export interface StatsMessages {
  generated_at: string;
  flags: {
    open: number;
    handled: number;
    opened_last_7_days: Metric;
    oldest_open_at: string | null;
    oldest_open_age_days: number | null;
    by_status: CountByKey[];
    /** The reason a student picked: wrong-fact, typo, confusing, broken, other. */
    by_reason: CountByKey[];
    /** Open reports per page path, the 10 pages with the most. */
    open_by_page: CountByKey[];
  };
  inbox: {
    by_status: CountByKey[];
    by_source: CountByKey[];
    oldest_new_at: string | null;
    oldest_new_age_days: number | null;
  };
  links: { flags_inbox: '/admin/flags' };
}

// -------------------------------------------------------------------------------------------------- money (existing)

/** One row of the EXISTING `crm_money_by_month(p_months integer default 12)`. Whole cents. Not rebuilt here. */
export interface MoneyMonthRow {
  month: string;
  currency: string;
  money_in: number;
  money_out: number;
  net: number;
}

// ------------------------------------------------------------------------------------------------- crm_sponsor_kit

export interface Definition {
  term: string;
  text: string;
  source: string;
}

export interface InventoryGroup {
  /** A group of pages where a sponsor slot could sit: home, learn, play, anatomy, other, or __other for folded small groups. */
  key: string;
  label: string;
  page_views: number;
  page_views_per_day: number;
}

/** `crm_sponsor_kit(p_days integer default 30)`. p_days must be 30 or 90. */
export interface SponsorKit extends Envelope {
  privacy: { floor: number; method: string };
  audience: {
    accounts_total: Metric;
    accounts_growth_rate: Metric;
    launch_list_total: Metric;
    launch_list_growth_rate: Metric;
  };
  traffic: {
    visits: Metric;
    page_views: Metric;
    /** Cloudflare Web Analytics has no unique-visitor number, so this is always unavailable. */
    unique_visitors: { available: false; reason: string };
  };
  learners: {
    active_learners: Metric;
    engaged_learners: Metric;
    sessions_per_learner_per_week: Metric;
    return_rate: Metric;
  };
  content_areas: {
    /** Study areas by learners (needs accounts). */
    study_modules: BucketList;
    /** Site sections by page views (works without accounts): learn, play (games), anatomy, home, other. */
    site_sections: BucketList;
  };
  geography: BucketList;
  devices: BucketList;
  inventory: {
    groups: InventoryGroup[];
    /** Page views of the game pages per day: an estimate, because game plays are not sent to Cueory. */
    game_page_views_per_day: Metric;
  };
  definitions: Definition[];
  data_quality: DataQuality;
  not_captured: string[];
}

// ------------------------------------------------------------------------------------------------------- RPC names

export const CRM_STATS_RPC = {
  overview: 'crm_stats_overview',
  audience: 'crm_stats_audience',
  engagement: 'crm_stats_engagement',
  traffic: 'crm_stats_traffic',
  messages: 'crm_stats_messages',
  sponsorKit: 'crm_sponsor_kit',
  /** Existing function from 20261129093700_crm_schema.sql. */
  moneyByMonth: 'crm_money_by_month',
} as const;

export interface CrmStatsRpcMap {
  crm_stats_overview: { args: { p_days?: 30 | 90 }; returns: StatsOverview };
  crm_stats_audience: { args: { p_days?: number }; returns: StatsAudience };
  crm_stats_engagement: { args: { p_days?: number; p_tz?: string }; returns: StatsEngagement };
  crm_stats_traffic: { args: { p_days?: number }; returns: StatsTraffic };
  crm_stats_messages: { args: Record<string, never>; returns: StatsMessages };
  crm_sponsor_kit: { args: { p_days?: 30 | 90 }; returns: SponsorKit };
  crm_money_by_month: { args: { p_months?: number }; returns: MoneyMonthRow[] };
}
