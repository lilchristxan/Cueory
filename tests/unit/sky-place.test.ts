import { describe, expect, it } from 'vitest';
import { placeForTimeZone, resolvePlace } from '../../src/scripts/sky/place';
import { zoneCoordinates } from '../../src/scripts/sky/zones';

describe('sky place (w3)', () => {
  it.each([
    ['America/Phoenix', 33.448333, -112.073333],
    ['Europe/London', 51.508333, -0.125278],
    ['Asia/Kolkata', 22.533333, 88.366667],
    ['Australia/Sydney', -33.866667, 151.216667],
    ['Pacific/Chatham', -43.95, -176.55],
  ] as const)('converts IANA ISO 6709 coordinates for %s', (zone, latitudeDeg, longitudeDeg) => {
    expect(placeForTimeZone(zone)).toEqual({ latitudeDeg, longitudeDeg });
  });

  it('supports aliases without losing country-specific geographic points', () => {
    expect(placeForTimeZone('US/Arizona')).toEqual(placeForTimeZone('America/Phoenix'));
    expect(placeForTimeZone('Europe/Kiev')).toEqual(placeForTimeZone('Europe/Kyiv'));
    expect(placeForTimeZone('Atlantic/Reykjavik').latitudeDeg).toBeGreaterThan(60);
    expect(placeForTimeZone('Africa/Abidjan').latitudeDeg).toBeLessThan(10);
  });

  it.each([["Africa/Asmera","Africa/Asmara"],["Pacific/Ponape","Pacific/Pohnpei"],["Pacific/Truk","Pacific/Chuuk"],["Iceland","Atlantic/Reykjavik"],["Asia/Chungking","Asia/Chongqing"],["Navajo","America/Shiprock"],["Australia/ACT","Australia/Canberra"],["America/Virgin","America/St_Thomas"],["America/Coral_Harbour","America/Atikokan"],["Pacific/Enderbury","Pacific/Kanton"]] as const)(
    'preserves the geographical alias %s for %s',
    (alias, canonical) => {
      expect(placeForTimeZone(alias)).toEqual(placeForTimeZone(canonical));
      // Some ICU versions return the old spelling; both names must map to
      // the same place regardless of which identifier this runtime exposes.
      if (['Africa/Asmara', 'Pacific/Pohnpei', 'Pacific/Chuuk', 'Atlantic/Reykjavik', 'America/Atikokan', 'Pacific/Kanton'].includes(canonical)) {
        const reported = Intl.DateTimeFormat('en-US', { timeZone: canonical }).resolvedOptions().timeZone;
        expect(placeForTimeZone(reported)).toEqual(placeForTimeZone(canonical));
      }
    },
  );

  it.each([["Antarctica/South_Pole",-90,0],["Asia/Chongqing",29.566667,106.583333],["America/Yellowknife",62.45,-114.35],["America/Montreal",45.516667,-73.566667],["America/Coral_Harbour",48.758611,-91.621667],["Pacific/Enderbury",-2.783333,-171.716667]] as const)(
    'retains historic geographic coordinates for %s',
    (zone, latitudeDeg, longitudeDeg) => {
      expect(placeForTimeZone(zone)).toEqual({ latitudeDeg, longitudeDeg });
    },
  );

  it('covers the IANA geographic table and all standard Zone and Link names', () => {
    expect(zoneCoordinates.size).toBe(598);
    expect(zoneCoordinates.has('America/Coyhaique')).toBe(true);
    for (const zone of Intl.supportedValuesOf('timeZone')) {
      expect(zoneCoordinates.has(zone), zone).toBe(true);
    }
    for (const [name, [lat, lon]] of zoneCoordinates) {
      expect(Number.isFinite(lat) && Math.abs(lat) <= 90, name).toBe(true);
      expect(Number.isFinite(lon) && Math.abs(lon) <= 180, name).toBe(true);
    }
  });

  it('handles UTC, fixed offsets (reversed sign), and unknown values safely', () => {
    const equator = { latitudeDeg: 0, longitudeDeg: 0 };
    for (const zone of ['UTC', 'Etc/UTC', 'Etc/GMT', 'Factory', '', 'not/a-zone', '__proto__']) {
      expect(placeForTimeZone(zone)).toEqual(equator);
    }
    expect(placeForTimeZone('Etc/GMT+5')).toEqual({ latitudeDeg: 0, longitudeDeg: -75 });
    expect(placeForTimeZone('Etc/GMT-14')).toEqual({ latitudeDeg: 0, longitudeDeg: -150 });
  });

  it('defaults to the device IANA zone without requesting location', () => {
    expect(resolvePlace()).toEqual(placeForTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone));
  });

  it('uses exact opt-in coordinates without rounding, mutation or persistence', () => {
    const tempe = Object.freeze({ latitudeDeg: 33.425512345, longitudeDeg: -111.940012345 });
    const result = resolvePlace('America/Phoenix', tempe);
    expect(result).toEqual(tempe);
    expect(result).not.toBe(tempe);
    expect(resolvePlace('America/Phoenix')).toEqual(placeForTimeZone('America/Phoenix'));
    expect(resolvePlace('UTC', { latitudeDeg: -90, longitudeDeg: 180 })).toEqual({ latitudeDeg: -90, longitudeDeg: 180 });
    expect(resolvePlace('UTC', { latitudeDeg: 90, longitudeDeg: -180 })).toEqual({ latitudeDeg: 90, longitudeDeg: -180 });
  });

  it.each([
    null,
    { latitudeDeg: NaN, longitudeDeg: 0 },
    { latitudeDeg: 91, longitudeDeg: 0 },
    { latitudeDeg: 0, longitudeDeg: -181 },
    { latitudeDeg: 0, longitudeDeg: Infinity },
  ])('falls back to the zone for invalid or unavailable exact coordinates', (exact) => {
    expect(resolvePlace('America/Phoenix', exact)).toEqual(placeForTimeZone('America/Phoenix'));
  });
});
