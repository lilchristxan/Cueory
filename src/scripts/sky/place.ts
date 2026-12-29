// w3 — resolve an approximate place locally, or use explicit opt-in coordinates.
import type { Place } from './types';
import { zoneCoordinates } from './zones';

function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return 'Etc/UTC';
  }
}

/** No permission, storage or network access. Unknown zones use the UTC equator. */
export function placeForTimeZone(timeZone = deviceTimeZone()): Place {
  const [latitudeDeg, longitudeDeg] = zoneCoordinates.get(timeZone) ?? [0, 0];
  return { latitudeDeg, longitudeDeg };
}

/**
 * The caller may supply coordinates only after an explicit location opt-in.
 * Preserve their full precision for astronomy. Weather rounding belongs to
 * the weather client, not here. Invalid or missing coordinates use the zone.
 */
export function resolvePlace(timeZone?: string, exactCoordinates?: Place | null): Place {
  if (exactCoordinates) {
    const { latitudeDeg, longitudeDeg } = exactCoordinates;
    if (
      Number.isFinite(latitudeDeg) && Math.abs(latitudeDeg) <= 90 &&
      Number.isFinite(longitudeDeg) && Math.abs(longitudeDeg) <= 180
    ) {
      return { latitudeDeg, longitudeDeg };
    }
  }
  return placeForTimeZone(timeZone);
}
