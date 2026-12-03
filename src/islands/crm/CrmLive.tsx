import { useMemo } from 'react';
import CrmApp from './CrmApp';
import { liveSource } from './live';

/** The real CRM: numbers come from the owner-only database functions, fetched at visit time. */
export default function CrmLive() {
  const source = useMemo(() => liveSource(), []);
  return <CrmApp source={source} />;
}
