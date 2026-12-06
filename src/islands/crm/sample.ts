/**
 * SAMPLE DATA ONLY. Invented numbers in the exact shape of each CRM statistics answer, so screens and tests can render
 * without a database. None of it is real: no real figures, no personal data. The words "Sample" in the labels are not
 * in the real answers.
 */
import type {
  BucketList,
  DataQuality,
  Envelope,
  Metric,
  MoneyMonthRow,
  Period,
  SeriesPoint,
  SponsorKit,
  StatsAudience,
  StatsEngagement,
  StatsMessages,
  StatsOverview,
  StatsTraffic,
  Trend,
} from './contract';
import { K_ANONYMITY_FLOOR } from './contract';

const period = (days: number): Period => ({
  days,
  from: '2026-11-03',
  to: '2026-12-02',
  previous_from: '2026-10-04',
  previous_to: '2026-11-02',
});

const envelope = (days = 30): Envelope => ({
  generated_at: '2026-12-02T12:00:00Z',
  period: period(days),
  floor: K_ANONYMITY_FLOOR,
});

const trend = (direction: Trend['direction'], pct: number | null, days = 30): Trend => ({
  direction,
  pct,
  window_days: days,
  compared_to: `previous ${days} days`,
});

const metric = (
  key: string,
  label: string,
  value: number | null,
  extra: Partial<Metric> = {},
): Metric => ({
  key,
  label,
  value,
  unit: 'count',
  meaning: `Sample meaning for ${label}.`,
  trend: trend('up', 12.5),
  estimated: false,
  suppressed: false,
  source: 'derived',
  ...extra,
});

const list = (counts: BucketList['counts'], rows: Array<[string, string, number]>, folded = 0): BucketList => {
  const total = rows.reduce((sum, row) => sum + row[2], 0);
  return {
    counts,
    total,
    folded,
    buckets: rows.map(([key, label, value]) => ({ key, label, value, share: Math.round((value / total) * 1000) / 10 })),
  };
};

const series = (base: number): SeriesPoint[] =>
  Array.from({ length: 30 }, (_, i) => ({
    day: new Date(Date.UTC(2026, 10, 3 + i)).toISOString().slice(0, 10),
    value: base + ((i * 7) % 11),
  }));

const quality: DataQuality = {
  days_with_traffic_data: 30,
  days_with_launch_list_data: 30,
  learners_in_window: 42,
  last_pull: { cloudflare: '2026-12-02T04:00:00Z', kit: '2026-12-02T04:05:00Z', supabase: null },
  estimated: ['Sample: page views per visit is an estimate.'],
  warnings: [],
};

const notCaptured = ['Sample: game plays are not sent to Cueory.'];

export const sampleOverview: StatsOverview = {
  ...envelope(),
  headline: [
    metric('visits', 'Visits', 1200, { source: 'cloudflare_web_analytics' }),
    metric('pageviews', 'Page views', 3400, { source: 'cloudflare_web_analytics' }),
    metric('launch_total', 'Launch list', 240, { source: 'kit' }),
    metric('launch_new', 'New on launch list', 31, { source: 'kit' }),
    metric('accounts_total', 'Accounts', 58, { source: 'accounts' }),
    metric('accounts_new', 'New accounts', 9, { source: 'accounts', trend: trend('flat', 1.2) }),
    metric('active_learners_7d', 'Active learners (7 days)', 21, { source: 'study_progress' }),
    metric('open_flags', 'Open flags', 4, { source: 'flags', trend: trend('down', -20) }),
    metric('new_messages', 'New messages', 2, { source: 'crm_messages', trend: null }),
  ],
  money_this_month: [{ currency: 'USD', in: 2500, out: 500, net: 2000 }],
  series: {
    visits: series(30),
    pageviews: series(90),
    launch_signups: series(1),
    accounts_new: series(0),
    active_learners: series(5),
    flags_opened: series(0),
  },
  data_quality: quality,
};

export const sampleAudience: StatsAudience = {
  ...envelope(),
  launch_list: {
    total: metric('launch_total', 'Launch list', 240, { source: 'kit' }),
    new_in_period: metric('launch_new', 'New on launch list', 31, { source: 'kit' }),
    growth_rate: metric('launch_growth_rate', 'Launch list growth', 14.8, { unit: 'percent', source: 'kit' }),
    series_new: series(1),
    series_total: series(200),
  },
  accounts: {
    total: metric('accounts_total', 'Accounts', 58, { source: 'accounts' }),
    new_in_period: metric('accounts_new', 'New accounts', 9, { source: 'accounts' }),
    series_new: series(0),
  },
  learners: {
    weekly_active: metric('wau', 'Weekly active learners', 21, { source: 'study_progress' }),
    monthly_active: metric('mau', 'Monthly active learners', 42, { source: 'study_progress' }),
    new_learners: metric('new_learners', 'New learners', 12, { source: 'study_progress' }),
    returning_learners: metric('returning_learners', 'Returning learners', 30, { source: 'study_progress' }),
    series_weekly_active: [
      { day: '2026-11-09', value: 14 },
      { day: '2026-11-16', value: 17 },
      { day: '2026-11-23', value: 19 },
      { day: '2026-11-30', value: 21 },
    ],
  },
  campaigns: list('visits', [['tiktok', 'tiktok', 410], ['instagram', 'instagram', 220], ['__other', 'Other', 14]], 2),
  data_quality: quality,
};

export const sampleEngagement: StatsEngagement = {
  ...envelope(),
  tz: 'America/Phoenix',
  active_learners: metric('active_learners', 'Active learners', 42, { source: 'study_progress' }),
  engaged_learners: metric('engaged_learners', 'Engaged learners', 27, { source: 'study_progress' }),
  habit_learners: metric('habit_learners', 'Learners with a habit', 9, { source: 'study_progress' }),
  return_rate: metric('return_rate', 'Return rate', 71.4, { unit: 'percent', source: 'study_progress' }),
  active_days_per_learner_per_week: metric('active_days', 'Active days per learner per week', 2.1, {
    unit: 'per_week',
    source: 'study_progress',
  }),
  sessions_per_learner_per_week: metric('sessions', 'Sessions per learner per week', 2.8, {
    unit: 'per_week',
    estimated: true,
    source: 'study_progress',
  }),
  lessons_completed: metric('lessons_completed', 'Lessons completed', 63, { source: 'study_progress' }),
  answers_checked: metric('answers_checked', 'Answers checked', 1900, { source: 'study_progress' }),
  correct_rate: metric('correct_rate', 'Share answered correctly', 68.2, { unit: 'percent', source: 'study_progress' }),
  content_areas: {
    modules: list('learners', [['M05', 'M05', 22], ['M06', 'M06', 15], ['__other', 'Other', 8]], 3),
    topics: list('learners', [['sample-topic-a', 'Sample topic A', 25], ['__other', 'Other', 9]], 2),
  },
  patterns: {
    by_weekday: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((label, i) => ({
      key: String(i + 1),
      label,
      share: [16, 17, 18, 16, 12, 9, 12][i]!,
    })),
    by_time_block: ['00-04', '04-08', '08-12', '12-16', '16-20', '20-24'].map((label, i) => ({
      key: label,
      label,
      share: [3, 9, 17, 20, 26, 25][i]!,
    })),
  },
  data_quality: quality,
  not_captured: notCaptured,
};

export const sampleTraffic: StatsTraffic = {
  ...envelope(),
  visits: metric('visits', 'Visits', 1200, { source: 'cloudflare_web_analytics' }),
  pageviews: metric('pageviews', 'Page views', 3400, { source: 'cloudflare_web_analytics' }),
  pages_per_visit: metric('pages_per_visit', 'Page views per visit', 2.8, {
    unit: 'ratio',
    estimated: true,
    source: 'cloudflare_web_analytics',
  }),
  top_pages: list('page_views', [['/', '/', 900], ['/play/wordpill', '/play/wordpill', 500], ['__other', 'Other', 300]], 6),
  referrers: list('visits', [['(direct)', 'Direct', 700], ['example.com', 'example.com', 120], ['__other', 'Other', 40]], 3),
  countries: list('visits', [['US', 'United States', 1000], ['__other', 'Other', 120]], 5),
  devices: list('visits', [['mobile', 'Mobile', 800], ['desktop', 'Desktop', 380], ['__other', 'Other', 20]], 1),
  browsers: list('visits', [['Chrome', 'Chrome', 600], ['Safari', 'Safari', 500], ['__other', 'Other', 100]], 2),
  operating_systems: list('visits', [['iOS', 'iOS', 500], ['Android', 'Android', 300], ['__other', 'Other', 400]], 2),
  series: { visits: series(30), pageviews: series(90) },
  data_quality: quality,
};

export const sampleMessages: StatsMessages = {
  generated_at: '2026-12-02T12:00:00Z',
  flags: {
    open: 4,
    handled: 11,
    opened_last_7_days: metric('flags_opened_7d', 'Flags opened (7 days)', 3, {
      source: 'flags',
      trend: trend('up', 50, 7),
    }),
    oldest_open_at: '2026-11-20T09:00:00Z',
    oldest_open_age_days: 12,
    by_status: [{ key: 'open', count: 4 }, { key: 'handled', count: 11 }],
    by_reason: [{ key: 'typo', count: 5 }, { key: 'confusing', count: 4 }, { key: 'other', count: 2 }],
    open_by_page: [{ key: '/sample/page', count: 2 }],
  },
  inbox: {
    by_status: [{ key: 'new', count: 2 }, { key: 'read', count: 3 }],
    by_source: [{ key: 'email', count: 4 }, { key: 'kofi', count: 1 }],
    oldest_new_at: '2026-11-30T09:00:00Z',
    oldest_new_age_days: 2,
  },
  links: { flags_inbox: '/admin/flags' },
};

export const sampleMoneyByMonth: MoneyMonthRow[] = [
  { month: '2026-11-01', currency: 'USD', money_in: 2500, money_out: 500, net: 2000 },
];

export const sampleSponsorKit: SponsorKit = {
  ...envelope(),
  privacy: {
    floor: K_ANONYMITY_FLOOR,
    method: 'Sample: groups with fewer than 10 are folded into Other; only totals and shares are shown.',
  },
  audience: {
    accounts_total: metric('accounts_total', 'Accounts', 58, { source: 'accounts' }),
    accounts_growth_rate: metric('accounts_growth_rate', 'Account growth', 18.4, { unit: 'percent', source: 'accounts' }),
    launch_list_total: metric('launch_list_total', 'Launch list', 240, { source: 'kit' }),
    launch_list_growth_rate: metric('launch_list_growth_rate', 'Launch list growth', 14.8, { unit: 'percent', source: 'kit' }),
  },
  traffic: {
    visits: metric('visits', 'Monthly visits', 1200, { source: 'cloudflare_web_analytics' }),
    page_views: metric('page_views', 'Monthly page views', 3400, { source: 'cloudflare_web_analytics' }),
    unique_visitors: { available: false, reason: 'Sample: Cloudflare Web Analytics has no unique-visitor number.' },
  },
  learners: {
    active_learners: metric('active_learners', 'Active learners', 42, { source: 'study_progress' }),
    engaged_learners: metric('engaged_learners', 'Engaged learners', 27, { source: 'study_progress' }),
    sessions_per_learner_per_week: metric('sessions', 'Sessions per learner per week', 2.8, {
      unit: 'per_week',
      estimated: true,
      source: 'study_progress',
    }),
    return_rate: metric('return_rate', 'Return rate', 71.4, { unit: 'percent', source: 'study_progress' }),
  },
  content_areas: {
    study_modules: list('learners', [['M05', 'M05', 22], ['__other', 'Other', 8]], 3),
    site_sections: list('page_views', [['learn', 'Learn', 1500], ['play', 'Games', 1200], ['__other', 'Other', 700]], 2),
  },
  geography: list('visits', [['US', 'United States', 1000], ['__other', 'Other', 120]], 5),
  devices: list('visits', [['mobile', 'Mobile', 800], ['desktop', 'Desktop', 380], ['__other', 'Other', 20]], 1),
  inventory: {
    groups: [
      { key: 'learn', label: 'Learn pages', page_views: 1500, page_views_per_day: 50 },
      { key: 'play', label: 'Game pages', page_views: 1200, page_views_per_day: 40 },
    ],
    game_page_views_per_day: metric('game_page_views_per_day', 'Game page views per day', 40, {
      unit: 'per_day',
      estimated: true,
      source: 'cloudflare_web_analytics',
    }),
  },
  definitions: [
    { term: 'Visits', text: 'Sample definition text.', source: 'https://developers.cloudflare.com/web-analytics/data-metrics/high-level-metrics/' },
  ],
  data_quality: quality,
  not_captured: notCaptured,
};
