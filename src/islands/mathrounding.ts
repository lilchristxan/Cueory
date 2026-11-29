import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_ROUNDING, loadRounding, saveRounding, type RoundMode, type RoundUnit, type RoundingSettings } from '../lib/math-board/rounding';

export interface RoundingApi {
  settings: RoundingSettings;
  set: (unit: RoundUnit, mode: RoundMode) => void;
}

/** The course rounding choices: defaults on the server, the saved ones after the page opens in the browser. */
export function useRounding(): RoundingApi {
  const [settings, setSettings] = useState<RoundingSettings>(DEFAULT_ROUNDING);
  useEffect(() => { setSettings(loadRounding()); }, []);
  const set = useCallback((unit: RoundUnit, mode: RoundMode) => {
    setSettings((prev) => {
      const next = { ...prev, [unit]: mode };
      saveRounding(next);
      return next;
    });
  }, []);
  return { settings, set };
}
