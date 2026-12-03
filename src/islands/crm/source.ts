/**
 * Where the CRM screens get their numbers. The screens only know `CrmSource`: the live one asks the database's
 * owner-only functions at visit time (nothing is in the static page), the sample one returns labeled made-up numbers
 * for /preview/admin-crm. The database decides who is the owner; this file never does.
 */
import { loadView, type AdminFlagsAdapter } from '../adminflags';
import type { Period } from './interpret';
import { provisionalSample, type CrmData } from './provisional';

export type LoadResult = { kind: 'ok'; data: CrmData } | { kind: 'refused' } | { kind: 'failed' };
export type FlagCount = { kind: 'ok'; open: number } | { kind: 'refused' } | { kind: 'failed' };

export interface CrmSource {
  sample: boolean;
  load(period: Period): Promise<LoadResult>;
  /** Open reports, for the badge in the navigation. */
  openFlags(): Promise<FlagCount>;
  /** Where "review the reports" goes. */
  flagsHref: string;
}

export const sampleSource: CrmSource = Object.freeze({
  sample: true,
  load: async (period: Period): Promise<LoadResult> => ({ kind: 'ok', data: provisionalSample(period) }),
  openFlags: async (): Promise<FlagCount> => ({ kind: 'ok', open: provisionalSample(30).messages.flagsOpen }),
  flagsHref: '/preview/admin-flags',
});

/** Open reports from the flag inbox's own adapter, so the CRM badge and the inbox can never disagree. */
export async function countOpenFlags(adapter: AdminFlagsAdapter): Promise<FlagCount> {
  const view = await loadView(adapter, 'open');
  return view.kind === 'ok' ? { kind: 'ok', open: view.rows.length } : { kind: view.kind };
}
