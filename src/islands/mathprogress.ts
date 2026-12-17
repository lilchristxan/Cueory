/** The med math answers saved on this device, read in the browser and kept fresh. Nothing is sent anywhere. */
import { useEffect, useState } from 'react';
import { emptyAdaptive, readAdaptive, type AdaptiveRecord } from '../scripts/adaptivestore';
import { browserStorage } from '../scripts/storage';

/** Empty on the server and on the first paint, then what this browser has saved; it refreshes when another tab saves or this one regains focus. */
export function useAdaptiveRecord(): AdaptiveRecord {
  const [record, setRecord] = useState<AdaptiveRecord>(emptyAdaptive);
  useEffect(() => {
    const storage = browserStorage();
    const refresh = () => setRecord(readAdaptive(storage));
    refresh();
    window.addEventListener('storage', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  return record;
}
