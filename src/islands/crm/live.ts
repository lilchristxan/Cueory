/**
 * The live CRM source: each screen calls its owner-only database function (docs/crm/CONTRACT.md) with the shared
 * Supabase client, as the flag inbox does. Every function checks `public.is_admin()` itself and refuses everyone else
 * with error 42501; this file only maps that refusal (and the other auth failures) to "refused" and everything else
 * to "failed". Raw database text is never shown.
 */
import { inboxAdapter } from '../adminflagsrpc';
import { getSupabase } from '../supabaseclient';
import type { CrmStatsRpcMap } from './contract';
import { countOpenFlags, type CallResult, type CrmFn, type CrmSource, type FlagCount } from './source';

/** Same codes the flag inbox treats as "not allowed": our refusal, a signed-out caller, an invalid session. */
const REFUSAL_CODES = new Set(['42501', '28000', 'PGRST301', 'PGRST302']);

export const isRefusal = (error: unknown): boolean => {
  const e = error as { code?: unknown; status?: unknown } | null;
  return !!e && ((typeof e.code === 'string' && REFUSAL_CODES.has(e.code)) || e.status === 401 || e.status === 403);
};

/** Cheap shape check: an object (or, for money, an array). Anything else is a failure, never drawn. */
export const looksRight = (fn: CrmFn, data: unknown): boolean => (fn === 'crm_money_by_month' ? Array.isArray(data) : typeof data === 'object' && data !== null && !Array.isArray(data));

export function liveSource(): CrmSource {
  return {
    sample: false,
    call: async <K extends CrmFn>(fn: K, args: CrmStatsRpcMap[K]['args']): Promise<CallResult<K>> => {
      try {
        const supabase = await getSupabase();
        if (!supabase) return { kind: 'refused' };
        const { data, error } = await supabase.rpc(fn, args as Record<string, unknown>);
        if (error) return isRefusal(error) ? { kind: 'refused' } : { kind: 'failed' };
        return looksRight(fn, data) ? { kind: 'ok', value: data as CrmStatsRpcMap[K]['returns'] } : { kind: 'failed' };
      } catch {
        return { kind: 'failed' };
      }
    },
    openFlags: async (): Promise<FlagCount> => {
      try {
        const supabase = await getSupabase();
        if (!supabase) return { kind: 'refused' };
        return await countOpenFlags(inboxAdapter((fn, args) => supabase.rpc(fn, args)));
      } catch {
        return { kind: 'failed' };
      }
    },
    flagsHref: '/admin/flags',
  };
}
