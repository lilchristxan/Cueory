import { describe, expect, it } from 'vitest';
import {
  FLAG_CONTEXT_KEYS, browserFrom, buildFlagContext, describeFlagContext, deviceTypeFrom, osFrom, themeFrom,
  timestampWithOffset, type FlagEnvironment,
} from '../../src/islands/flagcontext';
import { isFlagContext } from '../../src/islands/flag';

const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
const SAFARI_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const FIREFOX_LINUX = 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0';
const EDGE_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36 Edg/139.0.0.0';

const env = (over: Partial<FlagEnvironment> = {}): FlagEnvironment => ({
  now: new Date('2026-12-01T09:22:05Z'), timezoneOffsetMinutes: 420, userAgent: CHROME_WIN,
  viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, pixelRatio: 3,
  prefersDark: false, reducedMotion: false, rootFontPx: 16, language: 'en-US', online: true, signedIn: true, buildId: 'abc123def456', ...over,
});

describe('timestampWithOffset', () => {
  it('writes the local time with its offset', () => {
    expect(timestampWithOffset(new Date('2026-12-01T09:22:05Z'), 420)).toBe('2026-12-01T02:22:05-07:00');
    expect(timestampWithOffset(new Date('2026-12-01T09:22:05Z'), -330)).toBe('2026-12-01T14:52:05+05:30');
    expect(timestampWithOffset(new Date('2026-12-01T09:22:05Z'), 0)).toBe('2026-12-01T09:22:05+00:00');
  });
});

describe('browserFrom', () => {
  it('prefers userAgentData brands, skipping the placeholder brand and Chromium when a real name is there', () => {
    expect(browserFrom(CHROME_WIN, [{ brand: 'Not;A=Brand', version: '99' }, { brand: 'Chromium', version: '139' }, { brand: 'Microsoft Edge', version: '139' }])).toBe('Microsoft Edge 139');
    expect(browserFrom(CHROME_WIN, [{ brand: 'Not A(Brand', version: '8' }, { brand: 'Chromium', version: '139' }])).toBe('Chromium 139');
  });
  it('falls back to the user agent string', () => {
    expect(browserFrom(CHROME_WIN)).toBe('Chrome 139');
    expect(browserFrom(SAFARI_IOS)).toBe('Safari 18');
    expect(browserFrom(FIREFOX_LINUX)).toBe('Firefox 140');
    expect(browserFrom(EDGE_MAC)).toBe('Edge 139');
    expect(browserFrom('curl/8.0')).toBe('unknown');
  });
});

describe('osFrom', () => {
  it('reads the user agent string', () => {
    expect(osFrom(CHROME_WIN)).toBe('Windows NT 10.0');
    expect(osFrom(SAFARI_IOS)).toBe('iOS 18.1');
    expect(osFrom(FIREFOX_LINUX)).toBe('Linux');
    expect(osFrom(EDGE_MAC)).toBe('macOS 10.15.7');
    expect(osFrom('')).toBe('unknown');
  });
  it('uses the userAgentData platform, with the version when the string agrees', () => {
    expect(osFrom(CHROME_WIN, 'Windows')).toBe('Windows NT 10.0');
    expect(osFrom('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)', 'Chrome OS')).toBe('Chrome OS');
  });
});

describe('deviceTypeFrom', () => {
  it('uses the viewport, not just the user agent', () => {
    expect(deviceTypeFrom({ width: 390, height: 844 })).toBe('phone');
    expect(deviceTypeFrom({ width: 844, height: 390 }, true)).toBe('phone');
    expect(deviceTypeFrom({ width: 820, height: 1180 }, true)).toBe('tablet');
    expect(deviceTypeFrom({ width: 820, height: 1180 })).toBe('tablet');
    expect(deviceTypeFrom({ width: 1440, height: 900 })).toBe('desktop');
  });
});

describe('themeFrom', () => {
  it('says what shows and whether it was chosen', () => {
    expect(themeFrom(undefined, false)).toBe('light (device)');
    expect(themeFrom(undefined, true)).toBe('evening (device)');
    expect(themeFrom('dark', false)).toBe('evening (chosen)');
    expect(themeFrom('light', true)).toBe('light (chosen)');
  });
});

describe('buildFlagContext', () => {
  it('produces exactly the listed fields', () => {
    const context = buildFlagContext(env());
    expect(Object.keys(context)).toEqual([...FLAG_CONTEXT_KEYS]);
    expect(context).toEqual({
      app: 'abc123def456', sent_at: '2026-12-01T02:22:05-07:00', browser: 'Chrome 139', os: 'Windows NT 10.0', device: 'phone',
      viewport: '390x844', screen: '390x844', dpr: 3, theme: 'light (device)', reduced_motion: false, root_font_px: 16,
      language: 'en-US', online: true, signed_in: true,
    });
    expect(isFlagContext(context)).toBe(true);
  });

  it('carries no email, id, address, location or page content', () => {
    const text = JSON.stringify(buildFlagContext(env()));
    expect(text).not.toMatch(/@|ip|latitude|longitude|title|href|email/i);
  });

  it('survives odd browsers: missing build, nonsense numbers, long or control-character text', () => {
    const context = buildFlagContext(env({
      buildId: 'bad id!', pixelRatio: Number.NaN, rootFontPx: Number.NaN, language: `en\u0000${'x'.repeat(100)}`,
      viewport: { width: Number.NaN, height: 1e9 }, timezoneOffsetMinutes: 99999,
    }));
    expect(context.app).toBe('unknown');
    expect(context.dpr).toBe(1);
    expect(context.root_font_px).toBe(16);
    expect(context.language.length).toBeLessThanOrEqual(35);
    expect(context.language).not.toMatch(/\u0000/);
    expect(context.viewport).toBe('0x20000');
    expect(context.sent_at).toMatch(/[+-]24:00$/);
    expect(JSON.stringify(context).length).toBeLessThan(1200);
  });

  it('records text zoom, reduced motion, dark theme and being offline', () => {
    const context = buildFlagContext(env({ rootFontPx: 24, reducedMotion: true, prefersDark: true, online: false, signedIn: false }));
    expect(context).toMatchObject({ root_font_px: 24, reduced_motion: true, theme: 'evening (device)', online: false, signed_in: false });
  });
});

describe('describeFlagContext', () => {
  it('lists every field that is sent, with its actual value, and nothing more', () => {
    const context = buildFlagContext(env({ themeAttribute: 'dark' }));
    const rows = describeFlagContext(context);
    expect(rows).toHaveLength(FLAG_CONTEXT_KEYS.length);
    const shown = rows.map(row => row.value).join(' | ');
    for (const value of [context.app, context.sent_at, context.browser, context.os, context.device, context.viewport, context.screen, String(context.dpr), context.language]) {
      expect(shown).toContain(value);
    }
    expect(rows.find(row => row.label === 'Theme')?.value).toBe('Evening (chosen)');
  });
});

describe('isFlagContext refuses control characters, C0 and C1 (the database does too)', () => {
  for (const [name, bad] of [['a line break', 'a\nb'], ['a tab', 'a\tb'], ['DEL', 'a\u007fb'], ['NEL (C1)', 'a\u0085b'], ['U+009F (C1)', 'a\u009fb']] as const) {
    it(`refuses ${name} in a value`, () => {
      expect(isFlagContext({ ...buildFlagContext(env()), browser: bad })).toBe(false);
    });
  }
  it('still accepts ordinary text with accents and spaces', () => {
    expect(isFlagContext({ ...buildFlagContext(env()), language: 'es-ES', browser: 'Chrome 139 é' })).toBe(true);
  });
});
