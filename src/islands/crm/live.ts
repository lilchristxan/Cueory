/**
 * The live CRM source. The report count uses the flag inbox's own functions today. The numbers come from the CRM
 * functions of the data contract (docs/crm/CONTRACT.md); until they are wired here every visitor is refused, so the
 * page shows the one owner-only sentence and no numbers.
 */
import { inboxAdapter } from '../adminflagsrpc';
import { getSupabase } from '../supabaseclient';
import { countOpenFlags, type CrmSource, type FlagCount, type LoadResult } from './source';

export function liveSource(): CrmSource {
  return {
    sample: false,
    load: async (): Promise<LoadResult> => ({ kind: 'refused' }),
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
