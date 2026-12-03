/**
 * Where the CRM screens get their numbers. The screens only know `CrmSource`: the live one asks the database's
 * owner-only functions at visit time (nothing is in the static page); the sample one returns labeled made-up answers
 * for /preview/admin-crm. The database decides who is the owner; this file never does.
 */
import { loadView, type AdminFlagsAdapter } from '../adminflags';
import type { CrmStatsRpcMap } from './contract';
import {
  sampleAudience, sampleEngagement, sampleMessages, sampleMoneyByMonth, sampleOverview, sampleSponsorKit, sampleTraffic,
} from './sample';

export type CrmFn = keyof CrmStatsRpcMap;
export type CallResult<K extends CrmFn> = { kind: 'ok'; value: CrmStatsRpcMap[K]['returns'] } | { kind: 'refused' } | { kind: 'failed' };
export type FlagCount = { kind: 'ok'; open: number } | { kind: 'refused' } | { kind: 'failed' };

export interface CrmSource {
  /** True when every number is made up (the preview page). */
  sample: boolean;
  call<K extends CrmFn>(fn: K, args: CrmStatsRpcMap[K]['args']): Promise<CallResult<K>>;
  /** Open reports, for the badge in the navigation. */
  openFlags(): Promise<FlagCount>;
  /** Where "review the reports" goes. */
  flagsHref: string;
}

/** The sample answers always describe the 30 days they were written for; asking for another window re-labels the window. */
function retimed<T>(answer: T, days: number | undefined): T {
  if (!days || typeof answer !== 'object' || answer === null || !('period' in answer)) return answer;
  const a = answer as T & { period: { days: number; from: string; to: string; previous_from: string; previous_to: string } };
  const to = Date.parse(`${a.period.to}T00:00:00Z`);
  const day = 86_400_000;
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  const period = { days, from: iso(to - (days - 1) * day), to: a.period.to, previous_from: iso(to - (2 * days - 1) * day), previous_to: iso(to - days * day) };
  return JSON.parse(JSON.stringify({ ...a, period }).replaceAll('previous 30 days', `previous ${days} days`)) as T;
}

const SAMPLE_ANSWERS: { [K in CrmFn]: CrmStatsRpcMap[K]['returns'] } = {
  crm_stats_overview: sampleOverview,
  crm_stats_audience: sampleAudience,
  crm_stats_engagement: sampleEngagement,
  crm_stats_traffic: sampleTraffic,
  crm_stats_messages: sampleMessages,
  crm_sponsor_kit: sampleSponsorKit,
  crm_money_by_month: sampleMoneyByMonth,
};

export const sampleSource: CrmSource = Object.freeze({
  sample: true,
  call: async <K extends CrmFn>(fn: K, args: CrmStatsRpcMap[K]['args']): Promise<CallResult<K>> => ({
    kind: 'ok',
    value: retimed(SAMPLE_ANSWERS[fn], (args as { p_days?: number }).p_days) as CrmStatsRpcMap[K]['returns'],
  }),
  openFlags: async (): Promise<FlagCount> => ({ kind: 'ok', open: sampleMessages.flags.open }),
  flagsHref: '/preview/admin-flags',
});

/** Open reports from the flag inbox's own adapter, so the CRM badge and the inbox can never disagree. */
export async function countOpenFlags(adapter: AdminFlagsAdapter): Promise<FlagCount> {
  const view = await loadView(adapter, 'open');
  return view.kind === 'ok' ? { kind: 'ok', open: view.rows.length } : { kind: view.kind };
}
