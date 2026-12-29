import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const root = new URL('../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');
const guide = read('docs/SKY.md');
const brand = read('docs/BRAND.md');
const exception = brand.split('## Home-page living sky exception')[1]?.split('\n## ')[0] ?? '';

describe('living sky decision records (#1545)', () => {
  it('limits natural sky colors to the home background and keeps UI brand tokens', () => {
    expect(exception).toContain('home page only');
    expect(exception).toContain('background alone');
    expect(exception).toContain('retain the existing brand tokens');
    expect(guide).toContain('Other pages retain their existing');
  });

  it('keeps the updated conditional pins distinct from ink in both records', () => {
    for (const record of [guide, exception]) {
      expect(record).toContain('above 6°');
      expect(record).toContain('below −6°');
      expect(record).toContain('sunset + 90 minutes');
      expect(record).toContain('below 4°');
      expect(record).toContain('exceeds 0.6');
      expect(record).toContain('4.5:1');
    }
  });

  it('keeps text and its backplate matched throughout the decorative transition', () => {
    for (const record of [guide, exception]) {
      expect(record).toContain('text and backplate atomically');
      expect(record).toContain('decorative');
      expect(record).toContain('no fade under reduced motion');
    }
    expect(guide).toContain('intermediate frames');
  });

  it('records the home-only numerical contrast protections and first-paint gate', () => {
    for (const record of [guide, exception]) {
      for (const value of ['90% Ivory', '74% Ivory / 78% Walnut', '3.54:1 / 3.43:1', '5.30:1 / 5.06:1', '25% peak opacity', 'first paint', 'non-home']) {
        expect(record).toContain(value);
      }
    }
    expect(guide).toContain('body[data-living-sky]');
    expect(guide).toContain('scripts disabled');
    expect(guide).toContain('not deployed-site measurements');
  });

  it('records the opt-in release boundary and minimal same-origin response', () => {
    expect(guide).toContain('default off');
    expect(guide).toContain('one shared default-off switch');
    expect(guide).toContain('fail closed');
    expect(exception).toContain('default off');
    expect(guide).toContain("Only a visitor's tap");
    expect(guide).toContain('rounded to 0.1°');
    expect(guide).toContain('GET /api/sky?lat=..&lon=..');
    expect(guide).toContain('{ city, tempF, tempC, code, cloud, isDay }');
    expect(guide).toContain('needs-christian');
    expect(guide).toContain('No direct third-party browser calls');
  });

  it('records the fixed reference uniform and screen contract without extensions', () => {
    expect(guide).toContain('R T SA SX SY MA MX MY CL ST RN SN HL FL BX BS HR');
    expect(guide).toContain('x = 0.5 + ((azimuthDeg - 180) / 70) * 0.46');
    expect(guide).toContain('y = altitudeDeg / 45');
  });
});
