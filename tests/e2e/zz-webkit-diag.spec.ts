import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { markPanelsSeen } from './clock';

// Diagnostics only (probe branch, never merged): each test fails on purpose so the reading shows in the log.
type Cell = [number, number];
const sample = JSON.parse(readFileSync(new URL('../../content/games/suture/sample-01.json', import.meta.url), 'utf8')) as { words: { path: Cell[] }[] };
const order = [1, 0, 2, 3, 4, 5, 6];

test('DIAG reflow', async ({ page }) => {
  const out: unknown[] = [];
  for (const path of ['/learn/study-skills/learn-mode', '/learn/study-skills/fill-in', '/learn/study-skills/cards']) {
    await page.addInitScript(() => { try { localStorage.setItem('cueory-promo-seen', String(Date.now())); localStorage.setItem('cueory-signup-popup-seen', String(Date.now())); } catch { /* */ } });
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(path);
    await page.evaluate(() => document.documentElement.style.setProperty('font-size', '32px', 'important'));
    await expect(page.locator('h1')).toBeVisible();
    out.push(await page.evaluate((p) => {
      const c = document.documentElement.clientWidth;
      const wide: string[] = [];
      document.querySelectorAll('body *').forEach((e) => {
        const b = e.getBoundingClientRect(); const cs = getComputedStyle(e);
        if (b.right > c + 0.5) wide.push(`${e.tagName}.${String(e.className).slice(0, 50)} pos=${cs.position} ${Math.round(b.left)}..${Math.round(b.right)} w=${Math.round(b.width)}`);
      });
      return { p, c, s: document.documentElement.scrollWidth, bs: document.body.scrollWidth, wide: wide.slice(0, 25) };
    }, path));
  }
  throw new Error('DIAGREFLOW ' + JSON.stringify(out));
});

test('DIAG glove', async ({ page }) => {
  const START = Date.parse('2026-11-24T12:00:00Z');
  const logs: string[] = [];
  page.on('console', (m) => logs.push(m.text().slice(0, 140)));
  page.on('pageerror', (e) => logs.push('ERR ' + e.message));
  await page.clock.install({ time: new Date(START) });
  await page.addInitScript(() => {
    try { localStorage.setItem('cueory-promo-seen', String(Date.now())); localStorage.setItem('cueory-signup-popup-seen', String(Date.now())); } catch { /* */ }
    const decode = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = function (this: HTMLImageElement) {
      console.log('decode start ' + this.src.slice(-12));
      return decode.call(this).then((v) => { console.log('decode ok'); return v; }, (e) => { console.log('decode FAIL ' + e); throw e; });
    };
    const f = window.fetch;
    window.fetch = function (...a: Parameters<typeof fetch>) { console.log('fetch ' + String(a[0]).slice(-30)); return f.apply(window, a); };
  });
  await page.goto('/');
  await page.clock.fastForward(31 * 60_000);
  for (let i = 0; i < 6; i += 1) { await page.clock.runFor(1000); if (await page.getByTestId('glove-note').count()) break; await page.waitForTimeout(300); }
  await page.waitForTimeout(3000);
  const state = await page.evaluate(() => ({ sess: sessionStorage.getItem('cueory-glove-note'), hidden: document.hidden, active: document.activeElement?.tagName, now: Date.now() }));
  throw new Error('DIAGGLOVE ' + JSON.stringify({ note: await page.getByTestId('glove-note').count(), state, logs }));
});

test('DIAG share', async ({ page }) => {
  const logs: string[] = [];
  page.on('console', (m) => logs.push(m.text().slice(0, 140)));
  page.on('pageerror', (e) => logs.push('ERR ' + e.message));
  await page.clock.install({ time: new Date('2026-11-01T15:00:00') });
  await markPanelsSeen(page);
  await page.addInitScript(() => {
    const t0 = performance.now();
    const log = (s: string) => console.log(`${Math.round(performance.now() - t0)}ms ${s}`);
    const toBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (this: HTMLCanvasElement, cb: BlobCallback, ...r: unknown[]) {
      log(`toBlob call ${this.width}x${this.height}`);
      return (toBlob as (...a: unknown[]) => void).call(this, (b: Blob | null) => { log(`toBlob done ${b ? b.size : 'null'}`); cb(b); }, ...r);
    } as typeof toBlob;
    const load = document.fonts.load.bind(document.fonts);
    document.fonts.load = (...a: Parameters<typeof load>) => { log('fonts.load ' + a[0]); return load(...a).then((v) => { log('fonts.load ok ' + a[0] + ' n=' + v.length); return v; }, (e) => { log('fonts.load FAIL ' + e); throw e; }); };
    document.fonts.ready.then(() => log('fonts.ready ok'));
    const dr = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...a: unknown[]) {
      try { return (dr as (...x: unknown[]) => void).apply(this, a); } catch (e) { log('drawImage THROW ' + e); throw e; }
    } as typeof dr;
    const d = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!;
    Object.defineProperty(HTMLImageElement.prototype, 'src', { ...d, set(this: HTMLImageElement, v: string) {
      if (!String(v).startsWith('data:image/svg')) { d.set!.call(this, v); return; }
      log('svg image src set');
      this.addEventListener('load', () => log('svg image load ' + this.naturalWidth + 'x' + this.naturalHeight));
      this.addEventListener('error', () => log('svg image ERROR'));
      d.set!.call(this, v);
    } });
  });
  await page.goto('/play/piccline');
  await expect(page.getByTestId('suture')).toBeVisible();
  for (const index of order) {
    for (const [row, col] of sample.words[index]!.path) await page.getByTestId('suture').locator(`button[data-cell="${row},${col}"]`).click();
    await page.getByTestId('suture').getByRole('button', { name: 'submit' }).click();
  }
  await expect(page.getByTestId('share-dialog')).toBeVisible();
  await page.waitForTimeout(12_000);
  const dis = await page.getByTestId('share-dialog-save').isDisabled();
  throw new Error('DIAGSHARE ' + JSON.stringify({ saveDisabled: dis, logs: logs.filter((l) => !l.startsWith('The resource')) }));
});

const TREAT: Record<string, string> = {
  baseline: '',
  filterOff: '*, *::before, *::after { filter: none !important; -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }',
  animOff: '*, *::before, *::after { animation: none !important; }',
  headerOff: 'body > header, header { display: none !important; }',
  clock: '',
  clockAnimOff: '*, *::before, *::after { animation: none !important; }',
  all: '*, *::before, *::after { filter: none !important; -webkit-backdrop-filter: none !important; backdrop-filter: none !important; animation: none !important; box-shadow: none !important; transition: none !important; }',
};
for (const [game, selector] of [['wordpill', '[role="group"][aria-label="letters"] button'], ['sudoku', '[role="gridcell"]']] as const) {
  test(`DIAG pacing ${game}`, async ({ context }) => {
    test.setTimeout(280_000);
    const results: Record<string, unknown> = {};
    for (const [name, css] of Object.entries(TREAT)) {
      const page = await context.newPage();
      if (name.startsWith('clock')) await page.clock.install({ time: new Date('2026-11-01T15:00:00') });
      await markPanelsSeen(page);
      await page.goto(`/play/${game}`);
      await page.waitForTimeout(1000);
      if (css) await page.evaluate((c) => { const s = new CSSStyleSheet(); s.replaceSync(c); document.adoptedStyleSheets = [s]; }, css);
      await page.waitForTimeout(300);
      const frames = await page.evaluate(() => new Promise<number>((done) => { let n = 0; const end = performance.now() + 1500; const f = () => { n += 1; if (performance.now() < end) requestAnimationFrame(f); else done(n); }; requestAnimationFrame(f); setTimeout(() => done(-n), 6000); }));
      const taps: number[] = [];
      for (let i = 0; i < 3; i += 1) {
        const t = Date.now();
        await page.locator(selector).nth(i + 3).click({ timeout: 20_000 }).catch(() => undefined);
        taps.push(Date.now() - t);
      }
      results[name] = { frames, taps };
      await page.close();
    }
    throw new Error('DIAGPACE ' + game + ' ' + JSON.stringify(results));
  });
}

test('DIAG glove repeated', async ({ context }) => {
  test.setTimeout(240_000);
  const START = Date.parse('2026-11-24T12:00:00Z');
  const rows: unknown[] = [];
  for (let i = 0; i < 8; i += 1) {
    const page = await context.newPage();
    const logs: string[] = [];
    const t0 = Date.now();
    page.on('requestfailed', (r) => logs.push(`${Date.now() - t0}ms FAILED ${r.url().slice(-24)}`));
    page.on('response', (r) => { if (r.url().includes('/gloves/')) logs.push(`${Date.now() - t0}ms ${r.status()} ${r.url().slice(-20)}`); });
    page.on('console', (m) => { if (!m.text().startsWith('The resource')) logs.push(`${Date.now() - t0}ms ${m.text().slice(0, 100)}`); });
    await page.clock.install({ time: new Date(START) });
    await page.addInitScript(() => {
      try { localStorage.setItem('cueory-promo-seen', String(Date.now())); localStorage.setItem('cueory-signup-popup-seen', String(Date.now())); } catch { /* */ }
      const decode = HTMLImageElement.prototype.decode;
      HTMLImageElement.prototype.decode = function (this: HTMLImageElement) {
        return decode.call(this).then((v) => { console.log('decode ok'); return v; }, (e) => { console.log('decode FAIL ' + e); throw e; });
      };
    });
    await page.goto('/');
    await page.clock.fastForward(31 * 60_000);
    let shown = false;
    for (let step = 0; step < 6; step += 1) {
      await page.clock.runFor(1_000);
      if (await page.getByTestId('glove-note').count()) { shown = true; break; }
      await page.waitForTimeout(300);
    }
    const loopMs = Date.now() - t0;
    if (!shown) { await page.waitForTimeout(5000); shown = (await page.getByTestId('glove-note').count()) > 0; }
    rows.push({ i, shown, loopMs, totalMs: Date.now() - t0, logs });
    await page.close();
  }
  throw new Error('DIAGGLOVEREP ' + JSON.stringify(rows));
});

test('DIAG held stats chunk', async ({ context }) => {
  test.setTimeout(240_000);
  const rows: unknown[] = [];
  for (let i = 0; i < 4; i += 1) {
    const page = await context.newPage();
    const t0 = Date.now();
    const logs: string[] = [];
    page.on('pageerror', (e) => logs.push(`${Date.now() - t0}ms ERR ${e.message.slice(0, 100)}`));
    page.on('console', (m) => { if (!m.text().startsWith('The resource')) logs.push(`${Date.now() - t0}ms ${m.text().slice(0, 100)}`); });
    page.on('response', (r) => { if (/GameStatsPanel/.test(r.url())) logs.push(`${Date.now() - t0}ms chunk ${r.status()}`); });
    await page.clock.setFixedTime(new Date('2026-11-01T15:00:00'));
    await markPanelsSeen(page);
    await page.addInitScript(() => { try { if (!sessionStorage.getItem('diag-clean')) { localStorage.removeItem('cueory-game-stats'); sessionStorage.setItem('diag-clean', '1'); } } catch { /* */ } });
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/_astro\/GameStatsPanel\.[^/]+\.js$/, async (route) => { await held; await route.continue(); });
    await page.goto('/play/wordpill', { waitUntil: 'domcontentloaded' });
    const field = page.getByLabel('your guess', { exact: true });
    await field.fill('grace');
    await field.press('Enter');
    await expect(page.getByTestId('vialo-result')).toContainText('solved.');
    const card = page.getByTestId('share-dialog');
    await expect(card).toBeFocused();
    await card.getByRole('button', { name: 'close', exact: true }).click();
    const beforeRelease = Date.now() - t0;
    release();
    const samples: string[] = [];
    for (let k = 0; k < 24; k += 1) {
      samples.push(await page.evaluate(() => `${Math.round(performance.now())}:${(localStorage.getItem('cueory-game-stats') ?? 'null').length}:${[...document.querySelectorAll('astro-island')].map((n) => (n.getAttribute('component-url') ?? '').split('/').pop()!.slice(0, 14) + (n.hasAttribute('ssr') ? '*' : '')).join(',')}`));
      if (samples.at(-1)!.split(':')[1] !== '4') break;
      await page.waitForTimeout(250);
    }
    rows.push({ i, beforeRelease, samples: samples.slice(0, 3).concat(samples.slice(-2)), logs: logs.slice(0, 12) });
    await page.close();
  }
  throw new Error('DIAGHELD ' + JSON.stringify(rows));
});
