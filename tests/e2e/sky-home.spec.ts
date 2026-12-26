import { expect, test, type Page } from '@playwright/test';
import { fixClock, markPanelsSeen } from './clock';
import { contrastRatio, luminance } from '../unit/contrast';
import { trackDocumentRequests } from './document-requests';

// w18 / #1545. These are integration assertions against the real home page,
// not an injected sky fixture. Playwright's existing projects exercise all
// three approved sizes, both device palettes, and the release engines.
test.use({ timezoneId: 'America/Phoenix', reducedMotion: 'no-preference' });

const noon = new Date('2026-12-14T19:22:00Z');
const morning = new Date('2026-12-14T16:00:00Z');
const evening = new Date('2026-12-15T03:00:00Z');
const midnight = new Date('2026-12-15T07:00:00Z');
const sky = (page: Page) => page.locator('[data-sky-background]');
const canvas = (page: Page) => sky(page).locator('canvas');

type FrameUniforms = { SA: number; SX: number; SY: number; MA: number; MX: number; MY: number; CL: number; ST: number; RN: number; SN: number; HL: number; FL: number };

type Probe = {
  attempts: number;
  available: boolean;
  draws: number;
  altitude: number | null;
  violations: string[];
  locationRequests: number;
  firstPixel: number[] | null;
  firstDrawError: number | null;
  uniforms: FrameUniforms | null;
};
type SkyWindow = Window & { __w18Sky: Probe };
const requestTrackers = new WeakMap<Page, ReturnType<typeof trackDocumentRequests>>();
const weatherRequests = new WeakMap<Page, string[]>();

async function watch(page: Page, mode: 'normal' | 'no-webgl' | 'save-data' = 'normal') {
  const errors: string[] = [];
  requestTrackers.set(page, trackDocumentRequests(page));
  const weather: string[] = [];
  weatherRequests.set(page, weather);
  page.on('request', request => {
    const url = new URL(request.url());
    // Cover the default-off endpoint and the candidate third-party providers
    // explicitly, without treating unrelated existing site traffic as weather.
    if (url.pathname === '/api/sky' || /(?:^|\.)(?:weather\.gov|open-meteo\.com)$/.test(url.hostname)) {
      weather.push(url.href);
    }
  });
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.addInitScript(mode => {
    const probe: Probe = { attempts: 0, available: false, draws: 0, altitude: null, violations: [], locationRequests: 0, firstPixel: null, firstDrawError: null, uniforms: null };
    (window as unknown as SkyWindow).__w18Sky = probe;
    document.addEventListener('securitypolicyviolation', event => {
      probe.violations.push(event.effectiveDirective + ': ' + event.blockedURI);
    });
    // Count even a permission request that the browser would deny. Use a
    // synthetic denial so the test never accesses real location.
    const deny = (_success: PositionCallback, failure?: PositionErrorCallback | null) => {
      probe.locationRequests++;
      failure?.({ code: 1, message: 'w18 denied fixture', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
    };
    if (navigator.geolocation) {
      Object.defineProperty(navigator.geolocation, 'getCurrentPosition', { configurable: true, value: deny });
      Object.defineProperty(navigator.geolocation, 'watchPosition', { configurable: true, value: (...args: Parameters<typeof deny>) => { deny(...args); return 1; } });
    }
    if (mode === 'save-data') {
      Object.defineProperty(navigator, 'connection', {
        configurable: true,
        value: Object.assign(new EventTarget(), { saveData: true }),
      });
    }

    // Only instrument the living sky canvas. Existing home components are
    // untouched, and the normal path still executes native WebGL calls.
    const original = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      writable: true,
      value: function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
        const isSky = this.closest('[data-sky-background]') !== null &&
          (type === 'webgl' || type === 'experimental-webgl' || type === 'webgl2');
        if (isSky) {
          probe.attempts++;
          if (mode === 'no-webgl') return null;
        }
        const context = Reflect.apply(original, this, [type, ...args]);
        if (isSky && context) probe.available = true;
        return context;
      },
    });

    // The contract uses WebGL 1, uniform SA (solar altitude in degrees),
    // and a fullscreen triangle. Record values only from this canvas and
    // only after an actual native draw call.
    if (typeof WebGLRenderingContext !== 'undefined') {
      const prototype = WebGLRenderingContext.prototype;
      const originalDraw = prototype.drawArrays;
      Object.defineProperty(prototype, 'drawArrays', {
        configurable: true,
        writable: true,
        value: function (this: WebGLRenderingContext, ...args: Parameters<WebGLRenderingContext['drawArrays']>) {
          originalDraw.apply(this, args);
          if (!(this.canvas instanceof HTMLCanvasElement) ||
              !this.canvas.closest('[data-sky-background]')) return;
          probe.draws++;
          // Read only once, immediately after the first native draw. A canvas
          // with a broken shader, zero viewport or transparent framebuffer is
          // not a rendered sky, even if drawArrays was invoked.
          if (probe.draws === 1) {
            const pixel = new Uint8Array(4);
            this.readPixels(Math.floor(this.drawingBufferWidth / 2), Math.floor(this.drawingBufferHeight / 2),
              1, 1, this.RGBA, this.UNSIGNED_BYTE, pixel);
            probe.firstPixel = Array.from(pixel);
            probe.firstDrawError = this.getError();
          }
          const program = this.getParameter(this.CURRENT_PROGRAM) as WebGLProgram | null;
          const location = program && this.getUniformLocation(program, 'SA');
          if (program && location) {
            const altitude: unknown = this.getUniform(program, location);
            if (typeof altitude === 'number') {
              // Capture one coherent frame on a solar-state change, rather
              // than synchronously reading every uniform on every draw.
              if (probe.altitude !== altitude || probe.uniforms === null) {
                const names = ['SA', 'SX', 'SY', 'MA', 'MX', 'MY', 'CL', 'ST', 'RN', 'SN', 'HL', 'FL'] as const;
                const values: Partial<FrameUniforms> = {};
                for (const name of names) {
                  const loc = this.getUniformLocation(program, name);
                  const value: unknown = loc && this.getUniform(program, loc);
                  if (typeof value === 'number') values[name] = value;
                }
                if (names.every(name => typeof values[name] === 'number')) probe.uniforms = values as FrameUniforms;
                else probe.uniforms = null;
              }
              probe.altitude = altitude;
            }
          }
        },
      });
    }
  }, mode);
  return errors;
}

const readProbe = (page: Page) => page.evaluate(() => (window as unknown as SkyWindow).__w18Sky);

async function clean(page: Page, errors: string[]) {
  await page.waitForLoadState('load');
  await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  // Use the same document-request accounting as the existing CSP sweep.
  // A real 500ms quiet window is required; a stuck request fails with its URL.
  // Unlike networkidle, this remains meaningful after footer-triggered lazy loads.
  const network = requestTrackers.get(page)!;
  const started = Date.now();
  while (network.open.size > 0 || Date.now() - network.lastActivity < 500) {
    if (Date.now() - started > 20_000) {
      throw new Error('home requests did not settle: ' + ([...network.open.keys()].map(request => request.url()).join(', ') || 'still starting new requests'));
    }
    await page.waitForTimeout(100);
  }
  expect(errors, 'console and unhandled JavaScript errors').toEqual([]);
  const probe = await readProbe(page);
  expect(probe.violations, 'enforced CSP violations').toEqual([]);
  expect(probe.locationRequests, 'default home must not request location').toBe(0);
  expect(weatherRequests.get(page), 'default-off sky must not fetch weather locally or from candidate providers').toEqual([]);
}

// Check actual rendered gradient stops as well as the phase attribute.
// A stale placeholder or old brand ground cannot pass solely by changing data.
const phaseColors: Record<string, RegExp> = {
  day: /rgb\(36(?:\s*,\s*|\s+)88(?:\s*,\s*|\s+)159\)/,
  night: /rgb\(1(?:\s*,\s*|\s+)2(?:\s*,\s*|\s+)5\)/,
  astronomical: /rgb\(3(?:\s*,\s*|\s+)5(?:\s*,\s*|\s+)12\)/,
  sunset: /rgb\(21(?:\s*,\s*|\s+)40(?:\s*,\s*|\s+)88\)/,
};

async function expectActualPhase(page: Page, phase: string | RegExp) {
  await expect(sky(page)).toHaveAttribute('data-sky-fallback', phase);
  const actual = await sky(page).getAttribute('data-sky-fallback');
  const color = phaseColors[actual ?? ''];
  expect(color, 'known phase fixture: ' + actual).toBeDefined();
  await expect(sky(page)).toHaveCSS('background-image', color!);
}

async function openHome(page: Page, phase: string) {
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  const policy = response?.headers()['content-security-policy'] ??
    await page.locator('meta[http-equiv="content-security-policy" i]').getAttribute('content');
  expect(policy, 'home must enforce a CSP, not merely report zero violations').toBeTruthy();
  await expect(sky(page)).toHaveCount(1);
  await expect(sky(page)).toHaveAttribute('aria-hidden', 'true');
  await expectActualPhase(page, phase);
  await expect(sky(page)).toHaveCSS('position', 'fixed');
  await expect(sky(page)).toHaveCSS('pointer-events', 'none');
  await expect(sky(page)).toHaveCSS('background-image', /gradient\(/);
  await expect(page.locator('html')).toHaveAttribute('data-sky-ink', phase === 'day' ? 'dark' : 'light');
}


/** A correct gradient on an element buried under opaque scenes is not a visible sky. */
async function expectExposedSky(page: Page) {
  const scenes = page.locator('body[data-living-sky] .scene');
  expect(await scenes.count()).toBeGreaterThan(0);
  const blockers = await scenes.evaluateAll(elements => {
    const scratch = document.createElement('canvas');
    scratch.width = scratch.height = 1;
    const ctx = scratch.getContext('2d')!;
    const alpha = (color: string) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#ff00ff';
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      return ctx.getImageData(0, 0, 1, 1).data[3];
    };
    const blocks = (style: CSSStyleDeclaration) =>
      style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) !== 0 &&
      (style.backgroundImage !== 'none' || alpha(style.backgroundColor) !== 0);
    return elements.flatMap(el => {
      const failures: string[] = [];
      if (blocks(getComputedStyle(el))) failures.push(el.id + ' scene background');
      const before = getComputedStyle(el, '::before');
      if (before.content !== 'none' && before.content !== 'normal' && blocks(before)) {
        failures.push(el.id + ' scene::before background');
      }
      return failures;
    });
  });
  expect(blockers, 'scene-wide backgrounds must not cover the sky').toEqual([]);
}

/**
 * Verify actual rendered text/backplate colors, not merely a token declaration.
 * A translucent backing is composited over both extremes of the sRGB gamut.
 * The luminance interval is monotone; if it contains the foreground luminance,
 * the worst contrast is 1:1, otherwise the nearer endpoint is the worst.
 * This covers every sky color, including a lightning flash and stage artwork.
 */
async function expectReadableBackplates(page: Page) {
  for (const selector of ['#hero-heading', '#hero-heading .hero-accent', '#games-heading', '.games-subtitle']) {
    const text = page.locator(selector);
    await expect(text).toBeVisible();
    const sample = await text.evaluate(el => {
      const scratch = document.createElement('canvas');
      scratch.width = scratch.height = 1;
      const ctx = scratch.getContext('2d')!;
      const rgba = (color: string) => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = '#ff00ff';
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
        return Array.from(ctx.getImageData(0, 0, 1, 1).data);
      };
      const foreground = getComputedStyle(el);
      // The accent is painted within the heading's own backplate.
      const backing = getComputedStyle(el.closest('#hero-heading') ?? el);
      let opacity = 1;
      for (let current: Element | null = el; current; current = current.parentElement) {
        opacity *= Number(getComputedStyle(current).opacity);
      }
      return {
        text: rgba(foreground.getPropertyValue('-webkit-text-fill-color') || foreground.color),
        backing: rgba(backing.backgroundColor),
        backgroundImage: backing.backgroundImage,
        opacity,
      };
    });
    expect(sample.text[3], selector + ' opaque text').toBe(255);
    expect(sample.opacity, selector + ' visible text and backing').toBe(1);
    expect(sample.backgroundImage, selector + ' uniform backing').toBe('none');
    expect(sample.backing[3], selector + ' actual protective backing').toBeGreaterThan(0);
    const hex = (rgb: number[]) => '#' + rgb.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
    const alpha = sample.backing[3]! / 255;
    const ink = hex(sample.text);
    const over = (base: number) => hex(sample.backing.slice(0, 3).map(v => v * alpha + base * (1 - alpha)));
    const dark = over(0), light = over(255);
    const l = luminance(ink);
    const worst = l >= luminance(dark) && l <= luminance(light)
      ? 1 : Math.min(contrastRatio(ink, dark), contrastRatio(ink, light));
    expect(worst, selector + ' worst-case actual WCAG contrast').toBeGreaterThanOrEqual(4.5);
  }
}

async function noOverflowAndFixed(page: Page) {
  const check = async () => {
    const geometry = await sky(page).evaluate(el => {
      const r = el.getBoundingClientRect();
      return {
        x: r.x, y: r.y, width: r.width, height: r.height,
        // The layout viewport excludes non-overlay scrollbars (notably Firefox).
        viewportWidth: document.documentElement.clientWidth,
        viewportHeight: document.documentElement.clientHeight,
        scrollWidth: document.documentElement.scrollWidth,
        bodyWidth: document.body.scrollWidth,
      };
    });
    expect(Math.abs(geometry.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(geometry.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(geometry.width - geometry.viewportWidth)).toBeLessThanOrEqual(1);
    expect(Math.abs(geometry.height - geometry.viewportHeight)).toBeLessThanOrEqual(1);
    expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.viewportWidth);
    expect(geometry.bodyWidth).toBeLessThanOrEqual(geometry.viewportWidth);
  };
  await check();
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await check();
}

async function still(page: Page) {
  // A still sky has no canvas, rather than a blank or frozen WebGL surface.
  await expect(canvas(page)).toHaveCount(0);
  await expect(sky(page)).toHaveCSS('background-image', /gradient\(/);
  expect((await readProbe(page)).draws).toBe(0);
}

async function footerTheme(page: Page, name: 'Light' | 'Dark' | 'Follow device') {
  const footer = page.getByRole('contentinfo');
  const toggle = footer.locator('[data-footer-toggle]');
  await toggle.scrollIntoViewIfNeeded();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  const radio = footer.getByRole('group', { name: 'Theme' }).getByRole('radio', { name: name.toLowerCase(), exact: true });
  await radio.check();
  await expect(radio).toBeChecked();
  const choice = name === 'Follow device' ? null : name.toLowerCase();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('cueory-theme'))).toBe(choice);
  if (choice === null) await expect(page.locator('html')).not.toHaveAttribute('data-theme');
  else await expect(page.locator('html')).toHaveAttribute('data-theme', choice);
}

async function expectAltitude(page: Page, min: number, max: number) {
  await expect.poll(async () => {
    const { altitude } = await readProbe(page);
    return altitude !== null && altitude >= min && altitude <= max;
  }, { message: 'SA must match the real or pinned sun, not only the palette' }).toBe(true);
}


async function expectFrame(page: Page, expected: { sun: [number, number]; moon: [number, number]; sx: [number, number]; mx: [number, number] }) {
  await expectAltitude(page, ...expected.sun);
  await expect.poll(async () => {
    const u = (await readProbe(page)).uniforms;
    if (!u) return false;
    return u.SA >= expected.sun[0] && u.SA <= expected.sun[1] &&
      u.MA >= expected.moon[0] && u.MA <= expected.moon[1] &&
      u.SX >= expected.sx[0] && u.SX <= expected.sx[1] &&
      u.MX >= expected.mx[0] && u.MX <= expected.mx[1];
  }, { message: 'real sun and moon positions must reach the same shader frame' }).toBe(true);
  const u = (await readProbe(page)).uniforms!;
  expect(u.SY).toBeCloseTo(u.SA / 45, 5);
  expect(u.MY).toBeCloseTo(u.MA / 45, 5);
  expect(u.CL).toBeGreaterThanOrEqual(0.119);
  expect(u.CL).toBeLessThanOrEqual(0.421);
  expect([u.ST, u.RN, u.SN, u.HL, u.FL], 'default fair weather must not precipitate or flash').toEqual([0, 0, 0, 0, 0]);
}

test('home sky is viewport-fixed, drawn when WebGL is available, and home-only', async ({ page }) => {
  await fixClock(page, noon);
  const errors = await watch(page);
  const liveWeatherRequests: string[] = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/api/sky') liveWeatherRequests.push(request.url());
  });
  await openHome(page, 'day');

  // A native context must actually render. An unsupported browser must still
  // show the CSS sky. No browser project is skipped or silently passed.
  await expect.poll(async () => {
    const p = await readProbe(page);
    return p.attempts > 0 || await page.evaluate(() => typeof WebGLRenderingContext === 'undefined');
  }).toBe(true);
  if ((await readProbe(page)).available) {
    await expect(canvas(page)).toBeVisible();
    await expect.poll(async () => (await readProbe(page)).draws).toBeGreaterThan(1);
    const frame = await readProbe(page);
    expect(frame.firstDrawError, 'native WebGL first draw/readback').toBe(0);
    expect(frame.firstPixel?.[3], 'opaque rendered sky pixel').toBe(255);
    expect(frame.firstPixel?.slice(0, 3).some(channel => channel > 0), 'nonblank rendered sky pixel').toBe(true);
    // Independent Swiss Ephemeris (Moshier, topocentric, Phoenix at
    // 33.448333 N, 112.073333 W, sea level): Sun 33.33°, az 179.70°;
    // Moon 11.51°, az 114.59°. Allow for the approved visual ephemerides.
    await expectFrame(page, { sun: [32, 35], moon: [9, 14], sx: [0.47, 0.53], mx: [0.04, 0.10] });
    await expect.poll(() => canvas(page).evaluate(element => {
      const el = element as HTMLCanvasElement;
      const rect = el.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      return el.width === Math.round(rect.width * dpr) && el.height === Math.round(rect.height * dpr);
    })).toBe(true);
    await footerTheme(page, 'Dark');
    // Phoenix, Dec 14: sunset about 17:20; 90 minutes later the sun
    // is approximately -18 degrees. The old midnight pin would be ~-79.
    // Around 01:50–01:55 UTC the independent Moon altitude is 36–37°
    // and azimuth 216–218°. This catches a stale noon moon or a midnight pin.
    await expectFrame(page, { sun: [-22, -15], moon: [33, 39], sx: [0.95, 1.03], mx: [0.70, 0.79] });
    await footerTheme(page, 'Follow device');
    await expectFrame(page, { sun: [32, 35], moon: [9, 14], sx: [0.47, 0.53], mx: [0.04, 0.10] });
  } else {
    await still(page);
  }
  await expectExposedSky(page);
  await noOverflowAndFixed(page);
  await clean(page, errors);
  expect(liveWeatherRequests, 'no weather fetch before location opt-in').toEqual([]);
  await page.goto('/privacy');
  await expect(sky(page)).toHaveCount(0);
});

for (const mode of ['reduced-motion', 'no-webgl', 'save-data'] as const) {
  test(mode + ': still gradient at the real local time without a canvas', async ({ page }) => {
    await fixClock(page, midnight);
    if (mode === 'reduced-motion') await page.emulateMedia({ reducedMotion: 'reduce' });
    const errors = await watch(page, mode === 'reduced-motion' ? 'normal' : mode);
    await openHome(page, 'night');
    await still(page);
    if (mode === 'no-webgl') {
      await expect.poll(async () => (await readProbe(page)).attempts).toBeGreaterThan(0);
    } else {
      expect((await readProbe(page)).attempts).toBe(0);
    }
    await noOverflowAndFixed(page);
    await clean(page, errors);
  });
}

test('still sky follows the December 14 theme update, including restoration to real time', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await fixClock(page, midnight);
  const errors = await watch(page);
  await openHome(page, 'night');
  await expectExposedSky(page);
  await expectReadableBackplates(page);
  const realNight = await sky(page).evaluate(el => getComputedStyle(el).backgroundImage);
  await footerTheme(page, 'Dark');
  await expectActualPhase(page, 'night');
  await expect(sky(page)).toHaveCSS('background-image', realNight);
  await footerTheme(page, 'Light');
  await expectActualPhase(page, 'day');
  await expect(sky(page)).not.toHaveCSS('background-image', realNight);
  await expectExposedSky(page);
  await expectReadableBackplates(page);
  await footerTheme(page, 'Follow device');
  await expectActualPhase(page, 'night');
  await still(page);
  await clean(page, errors);

  await page.clock.setFixedTime(noon);
  await openHome(page, 'day');
  const realDay = await sky(page).evaluate(el => getComputedStyle(el).backgroundImage);
  await footerTheme(page, 'Light');
  await expect(sky(page)).toHaveCSS('background-image', realDay);
  await footerTheme(page, 'Dark');
  await expectActualPhase(page, /^(night|astronomical)$/);
  await expect(sky(page)).not.toHaveCSS('background-image', realDay);
  await footerTheme(page, 'Follow device');
  await expectActualPhase(page, 'day');
  await still(page);
  await clean(page, errors);
});

test('WebGL context loss notification removes the canvas and preserves the current still sky', async ({ page }) => {
  await fixClock(page, noon);
  const errors = await watch(page);
  await openHome(page, 'day');
  await expect.poll(async () => {
    const p = await readProbe(page);
    return p.attempts > 0 || await page.evaluate(() => typeof WebGLRenderingContext === 'undefined');
  }).toBe(true);
  if ((await readProbe(page)).available) {
    await expect(canvas(page)).toBeVisible();
    await expect.poll(async () => (await readProbe(page)).draws).toBeGreaterThan(0);
    // Exercise the real mount's event handler without forcing an actual
    // driver reset or adding a browser-specific console error.
    await canvas(page).dispatchEvent('webglcontextlost', { cancelable: true });
    await expect(canvas(page)).toHaveCount(0);
    await expectActualPhase(page, 'day');
    await expect(sky(page)).toHaveCSS('background-image', /gradient\(/);
  } else {
    await still(page);
  }
  await clean(page, errors);
});

for (const fixture of [
  { label: 'morning', date: morning, phase: 'day', real: [13, 19], keep: 'Light', pin: 'Dark', target: [-22, -15] },
  { label: 'evening', date: evening, phase: 'night', real: [-36, -29], keep: 'Dark', pin: 'Light', target: [32, 35] },
] as const) {
  test(fixture.label + ': theme preserves a qualifying real sky and pins only when necessary', async ({ page }) => {
    await fixClock(page, fixture.date);
    const errors = await watch(page);
    await openHome(page, fixture.phase);
    await expect.poll(async () => {
      const p = await readProbe(page);
      return p.attempts > 0 || await page.evaluate(() => typeof WebGLRenderingContext === 'undefined');
    }).toBe(true);
    const hasWebGL = (await readProbe(page)).available;
    if (hasWebGL) await expectAltitude(page, fixture.real[0], fixture.real[1]);
    else await still(page);
    await footerTheme(page, fixture.keep);
    await expectActualPhase(page, fixture.phase);
    if (hasWebGL) await expectAltitude(page, fixture.real[0], fixture.real[1]);
    await footerTheme(page, fixture.pin);
    await expect(page.locator('html')).toHaveAttribute('data-sky-ink', fixture.pin === 'Light' ? 'dark' : 'light');
    if (hasWebGL) await expectAltitude(page, fixture.target[0], fixture.target[1]);
    else {
      await expect(sky(page)).toHaveAttribute('data-sky-fallback', fixture.pin === 'Light' ? /^day$/ : /^(night|astronomical)$/);
      await still(page);
    }
    await footerTheme(page, 'Follow device');
    await expectActualPhase(page, fixture.phase);
    if (hasWebGL) await expectAltitude(page, fixture.real[0], fixture.real[1]);
    await clean(page, errors);
  });
}

test('changing reduced motion on a loaded home removes the animated canvas and preserves the still sky', async ({ page }) => {
  await fixClock(page, noon);
  const errors = await watch(page);
  await openHome(page, 'day');
  await expect.poll(async () => {
    const p = await readProbe(page);
    return p.attempts > 0 || await page.evaluate(() => typeof WebGLRenderingContext === 'undefined');
  }).toBe(true);
  if ((await readProbe(page)).available) {
    await expect(canvas(page)).toBeVisible();
    await expect.poll(async () => (await readProbe(page)).draws).toBeGreaterThan(0);
  } else await still(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(canvas(page)).toHaveCount(0);
  await expectActualPhase(page, 'day');
  await expect(sky(page)).toHaveCSS('background-image', /gradient\(/);
  await footerTheme(page, 'Dark');
  await expectActualPhase(page, /^(night|astronomical)$/);
  await expect(canvas(page)).toHaveCount(0);
  await clean(page, errors);
});

async function expectEveningExploreGlint(page: Page) {
  const first = page.getByTestId('explore-lessons');
  const second = page.getByTestId('explore-materials');

  async function checkGlint(tile: ReturnType<Page['getByTestId']>) {
    const sample = await tile.evaluate(el => {
      const scratch = document.createElement('canvas');
      scratch.width = scratch.height = 1;
      const ctx = scratch.getContext('2d')!;
      const rgba = (color: string) => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = '#ff00ff';
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
        return Array.from(ctx.getImageData(0, 0, 1, 1).data);
      };
      const style = getComputedStyle(el);
      const after = getComputedStyle(el, '::after');
      return {
        ink: rgba(style.color),
        panel: rgba(getComputedStyle(el.closest('.explore-panel')!).backgroundColor),
        tile: rgba(style.backgroundColor),
        peak: rgba(style.getPropertyValue('--explore-glint').trim()),
        animation: after.animationName,
        gradient: after.backgroundImage,
      };
    });
    // The actual pseudo-element sweeps the tile; the center of its gradient
    // is the brightest possible backing at any animation phase.
    expect(sample.animation).toContain('explore-glint');
    expect(sample.gradient).toContain('linear-gradient');
    expect(sample.peak[3]).toBeGreaterThan(0);
    expect(sample.peak[3]).toBeLessThanOrEqual(64); // 25% alpha, rounded to 8 bits.
    const over = (top: number[], base: number[]) => top.slice(0, 3).map((v, i) => {
      const a = top[3]! / 255;
      return v * a + base[i]! * (1 - a);
    });
    const hex = (rgb: number[]) => '#' + rgb.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
    const brightest = over(sample.peak, over(sample.tile, over(sample.panel, [255, 255, 255])));
    const ink = hex(sample.ink), background = hex(brightest);
    expect(sample.ink[3]).toBe(255);
    expect(luminance(ink)).toBeGreaterThan(luminance(background));
    expect(contrastRatio(ink, background)).toBeGreaterThanOrEqual(4.5);
  }

  await first.hover();
  await checkGlint(first);
  await page.mouse.move(0, 0);
  await first.focus();
  await page.keyboard.press('Tab');
  await expect(second).toBeFocused();
  await expect.poll(() => second.evaluate(el => el.matches(':focus-visible'))).toBe(true);
  await checkGlint(second);
}

test.describe('initial CSS sky without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the home has a legible day/night gradient before scripts run', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);
    await expect(sky(page)).toHaveCount(1);
    await expect(sky(page)).toHaveAttribute('aria-hidden', 'true');
    await expect(sky(page)).toHaveCSS('position', 'fixed');
    await expect(sky(page)).toHaveCSS('background-image', /gradient\(/);
    await expect(canvas(page)).toHaveCount(0);
    await expectExposedSky(page);
    await expectReadableBackplates(page);
    const day = await sky(page).evaluate(el => getComputedStyle(el).backgroundImage);
    // W13's approved day token starts with RGB 36 88 159. Check the
    // computed image, not just the existence of the custom property:
    // the old brand ground is also a gradient and must not pass.
    expect(day).toMatch(/rgb\(36(?:\s*,\s*|\s+)88(?:\s*,\s*|\s+)159\)/);
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(sky(page)).toHaveCSS('background-image', /gradient\(/);
    await expect(sky(page)).not.toHaveCSS('background-image', day);
    await expect(sky(page)).toHaveCSS('background-image', /rgb\(1(?:\s*,\s*|\s+)2(?:\s*,\s*|\s+)5\)/);
    await expectExposedSky(page);
    await expectReadableBackplates(page);
    await expect(canvas(page)).toHaveCount(0);
    // CSS-only controls must remain readable while the pre-state glint runs.
    await expectEveningExploreGlint(page);
  });
});

test('a still home updates its sky and ink as real time passes, without a reload', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // Phoenix, Dec 14: 16:50 ~5.07°, 17:00 ~3.35°, 17:05 ~2.50°.
  // The ink threshold (4°) and the still-phase boundary (3°) are separate.
  // Install the browser clock before loading the page; run actual app
  // timers rather than injecting SkyState, a theme event or fake DOM data.
  await page.clock.install({ time: new Date('2026-12-14T23:50:00Z') });
  await markPanelsSeen(page);
  const errors = await watch(page);
  await openHome(page, 'day');
  await expect(page.locator('html')).toHaveAttribute('data-sky-ink', 'dark');
  await still(page);

  await page.clock.fastForward(10 * 60_000);
  await expectActualPhase(page, 'day');
  await expect(page.locator('html')).toHaveAttribute('data-sky-ink', 'light');
  await still(page);

  await page.clock.fastForward(5 * 60_000);
  await expectActualPhase(page, 'sunset');
  await expect(page.locator('html')).toHaveAttribute('data-sky-ink', 'light');
  await still(page);

  await footerTheme(page, 'Light');
  await expectActualPhase(page, 'day');
  await expect(page.locator('html')).toHaveAttribute('data-sky-ink', 'dark');
  await footerTheme(page, 'Follow device');
  await expectActualPhase(page, 'sunset');
  await expect(page.locator('html')).toHaveAttribute('data-sky-ink', 'light');
  await still(page);
  await clean(page, errors);
});

test('evening Explore hover and keyboard focus retain AA at the brightest glint', async ({ page }) => {
  await fixClock(page, midnight);
  // Use the real still mount, without GPU work competing with interactions.
  const errors = await watch(page, 'no-webgl');
  await openHome(page, 'night');
  await still(page);
  await expectEveningExploreGlint(page);
  await clean(page, errors);
});
