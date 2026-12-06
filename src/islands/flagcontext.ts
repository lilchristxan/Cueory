/**
 * The device details a "Flag or comment" report carries, so a problem can be diagnosed (pure; no DOM access).
 *
 * Nothing here runs until the student opens the form's "What we send" list or sends a report: readFlagEnvironment()
 * reads values that are already in the browser (no request, no storage, no third party), buildFlagContext() turns
 * them into the small record that is sent, and describeFlagContext() lists exactly that record in words for the
 * student. The list below is the whole set: no IP address (we never read it), no location, no page content, no
 * email, no account id. Keep it in step with the privacy page, with FLAG_CONTEXT_KEYS in
 * flagshape.ts and with the key list in the table CHECK and submit_flag_with_context of
 * 20261205090000_flag_page_context.sql.
 */

export type FlagDeviceType = 'phone' | 'tablet' | 'desktop';

/** What the browser tells us, as plain values. Built by readFlagEnvironment, or by hand in tests. */
export interface FlagEnvironment {
  now: Date;
  /** minutes behind UTC, as Date.getTimezoneOffset reports it (so UTC+2 is -120). */
  timezoneOffsetMinutes: number;
  userAgent: string;
  uaBrands?: ReadonlyArray<{ brand: string; version: string }>;
  uaPlatform?: string;
  uaMobile?: boolean;
  viewport: { width: number; height: number };
  screen: { width: number; height: number };
  pixelRatio: number;
  /** <html data-theme>: 'light', 'dark' or absent (follow the device). */
  themeAttribute?: string;
  /** (prefers-color-scheme: dark) */
  prefersDark: boolean;
  reducedMotion: boolean;
  /** The root element's computed font size in px (16 unless the student changed their text size). */
  rootFontPx: number;
  language: string;
  online: boolean;
  signedIn: boolean;
  buildId?: string;
}

export interface FlagContext {
  app: string;
  sent_at: string;
  browser: string;
  os: string;
  device: FlagDeviceType;
  viewport: string;
  screen: string;
  dpr: number;
  theme: string;
  reduced_motion: boolean;
  root_font_px: number;
  language: string;
  online: boolean;
  signed_in: boolean;
}

import { FLAG_CONTEXT_KEYS } from './flagshape';
export { FLAG_CONTEXT_KEYS };

const clip = (value: string, max: number) => [...value.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim()].slice(0, max).join('');

/** 2026-12-01T02:22:05-07:00: the student's local time with its offset, so we can read their clock and zone. */
export function timestampWithOffset(now: Date, offsetMinutes: number): string {
  const local = new Date(now.getTime() - offsetMinutes * 60_000);
  const sign = offsetMinutes <= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${local.toISOString().slice(0, 19)}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** Browser name and version: userAgentData brands when the browser has them, else the user agent string. */
export function browserFrom(
  userAgent: string, brands?: ReadonlyArray<{ brand: string; version: string }>,
): string {
  const real = (brands ?? []).filter(item => item && typeof item.brand === 'string' && !/not.?a.?brand|^$/i.test(item.brand));
  if (real.length) {
    const preferred = real.find(item => !/^chromium$/i.test(item.brand)) ?? real[0]!;
    return clip(`${preferred.brand} ${preferred.version}`, 60);
  }
  const ua = userAgent;
  const found = (
    [
      [/\bEdg(?:e|A|iOS)?\/([\d.]+)/, 'Edge'],
      [/\bOPR\/([\d.]+)/, 'Opera'],
      [/\bSamsungBrowser\/([\d.]+)/, 'Samsung Internet'],
      [/\b(?:FxiOS|Firefox)\/([\d.]+)/, 'Firefox'],
      [/\b(?:CriOS|Chrome)\/([\d.]+)/, 'Chrome'],
      [/\bVersion\/([\d.]+).*Safari\//, 'Safari'],
    ] as const
  ).find(([pattern]) => pattern.test(ua));
  if (!found) return 'unknown';
  return `${found[1]} ${ua.match(found[0])![1]!.split('.')[0]}`;
}

/** Operating system: the userAgentData platform when there is one, else the user agent string (with its version where it gives one). */
export function osFrom(userAgent: string, platform?: string): string {
  const ua = userAgent;
  const fromUa = (): string => {
    let match = /Windows NT ([\d.]+)/.exec(ua);
    if (match) return `Windows NT ${match[1]}`;
    match = /(?:iPhone|CPU) OS ([\d_]+)/.exec(ua) ?? /iPad.*OS ([\d_]+)/.exec(ua);
    if (match && /iPhone|iPad|iPod/.test(ua)) return `iOS ${match[1]!.replace(/_/g, '.')}`;
    match = /Android ([\d.]+)/.exec(ua);
    if (match) return `Android ${match[1]}`;
    match = /Mac OS X ([\d_.]+)/.exec(ua);
    if (match) return `macOS ${match[1]!.replace(/_/g, '.')}`;
    if (/CrOS/.test(ua)) return 'ChromeOS';
    if (/Linux/.test(ua)) return 'Linux';
    return 'unknown';
  };
  const fromPlatform = platform && platform.trim() ? clip(platform, 40) : '';
  const detailed = fromUa();
  // userAgentData names the platform; the user agent string adds a version only where it still gives a real one.
  if (!fromPlatform) return detailed;
  if (detailed !== 'unknown' && detailed.toLowerCase().includes(fromPlatform.toLowerCase())) return detailed;
  return fromPlatform;
}

/** Phone, tablet or desktop from the viewport's shorter side and the user agent's mobile hint (a window is not a device). */
export function deviceTypeFrom(viewport: { width: number; height: number }, mobileHint?: boolean, userAgent = ''): FlagDeviceType {
  const shorter = Math.min(viewport.width, viewport.height);
  if (shorter < 600) return 'phone';
  if (shorter < 1024 && (mobileHint === true || /iPad|Android|Tablet/i.test(userAgent))) return 'tablet';
  if (shorter < 900 && viewport.width < 1024) return 'tablet';
  return 'desktop';
}

/** "light (device)", "evening (chosen)": the palette that is showing and whether the student picked it or the device decided. */
export function themeFrom(themeAttribute: string | undefined, prefersDark: boolean): string {
  const chosen = themeAttribute === 'light' || themeAttribute === 'dark';
  const showing = chosen ? themeAttribute === 'dark' : prefersDark;
  return `${showing ? 'evening' : 'light'} (${chosen ? 'chosen' : 'device'})`;
}

const whole = (value: number, min: number, max: number, fallback: number) =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;

/** The record that is sent. Every value is clipped and typed, so the database's limits can never be exceeded by an unusual browser. */
export function buildFlagContext(env: FlagEnvironment): FlagContext {
  const size = (box: { width: number; height: number }) => `${whole(box.width, 0, 20_000, 0)}x${whole(box.height, 0, 20_000, 0)}`;
  const build = typeof env.buildId === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(env.buildId) ? env.buildId : 'unknown';
  const dpr = Number.isFinite(env.pixelRatio) ? Math.min(10, Math.max(0.1, Math.round(env.pixelRatio * 100) / 100)) : 1;
  return {
    app: build,
    sent_at: timestampWithOffset(env.now, whole(env.timezoneOffsetMinutes, -1_440, 1_440, 0)),
    browser: browserFrom(env.userAgent, env.uaBrands),
    os: osFrom(env.userAgent, env.uaPlatform),
    device: deviceTypeFrom(env.viewport, env.uaMobile, env.userAgent),
    viewport: size(env.viewport),
    screen: size(env.screen),
    dpr,
    theme: themeFrom(env.themeAttribute, env.prefersDark),
    reduced_motion: env.reducedMotion === true,
    root_font_px: whole(env.rootFontPx, 1, 200, 16),
    language: clip(env.language || 'unknown', 35),
    online: env.online === true,
    signed_in: env.signedIn === true,
  };
}

/** The same record in words, one line per field, for the student's "What we send" list. */
export function describeFlagContext(context: FlagContext): Array<{ label: string; value: string }> {
  const yes = (value: boolean) => (value ? 'yes' : 'no');
  return [
    { label: 'App version', value: context.app },
    { label: 'Time sent', value: context.sent_at },
    { label: 'Browser', value: context.browser },
    { label: 'Operating system', value: context.os },
    { label: 'Device type', value: context.device },
    { label: 'Window size', value: `${context.viewport} px` },
    { label: 'Screen size', value: `${context.screen} px` },
    { label: 'Pixel ratio', value: String(context.dpr) },
    { label: 'Theme', value: context.theme.charAt(0).toUpperCase() + context.theme.slice(1) },
    { label: 'Reduced motion', value: yes(context.reduced_motion) },
    { label: 'Text size', value: `${context.root_font_px} px` },
    { label: 'Language', value: context.language },
    { label: 'Online', value: yes(context.online) },
    { label: 'Signed in', value: yes(context.signed_in) },
  ];
}

/** Reads the environment from a browser window. The only DOM-touching function here; it makes no request. */
export function readFlagEnvironment(win: Window, signedIn: boolean, buildId?: string): FlagEnvironment {
  const nav = win.navigator as Navigator & {
    userAgentData?: { brands?: Array<{ brand: string; version: string }>; platform?: string; mobile?: boolean };
  };
  const root = win.document.documentElement;
  const fontPx = Number.parseFloat(win.getComputedStyle(root).fontSize);
  const query = (text: string) => { try { return win.matchMedia(text).matches; } catch { return false; } };
  return {
    now: new Date(),
    timezoneOffsetMinutes: new Date().getTimezoneOffset(),
    userAgent: nav.userAgent ?? '',
    ...(nav.userAgentData?.brands ? { uaBrands: [...nav.userAgentData.brands] } : {}),
    ...(nav.userAgentData?.platform ? { uaPlatform: nav.userAgentData.platform } : {}),
    ...(typeof nav.userAgentData?.mobile === 'boolean' ? { uaMobile: nav.userAgentData.mobile } : {}),
    viewport: { width: win.innerWidth, height: win.innerHeight },
    screen: { width: win.screen?.width ?? 0, height: win.screen?.height ?? 0 },
    pixelRatio: win.devicePixelRatio || 1,
    ...(root.dataset.theme ? { themeAttribute: root.dataset.theme } : {}),
    prefersDark: query('(prefers-color-scheme: dark)'),
    reducedMotion: query('(prefers-reduced-motion: reduce)'),
    rootFontPx: Number.isFinite(fontPx) ? fontPx : 16,
    language: nav.language ?? '',
    online: nav.onLine !== false,
    signedIn,
    ...(buildId ? { buildId } : {}),
  };
}
