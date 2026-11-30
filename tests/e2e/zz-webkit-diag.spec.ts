import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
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

const PK = 'min(var(--game-frame-max-board), max(var(--vialo-board-min), calc((100dvh - var(--vialo-board-reserve)) * var(--vialo-art-width-per-height))))';
const SHADOW_SIBLING = `.vialo-pack-wrap { filter: none !important; position: relative; } .vialo-pack-wrap::before { content: ""; position: absolute; top: 0; left: 0; right: 0; margin-inline: auto; inline-size: ${PK}; aspect-ratio: var(--vialo-art-ratio); background: var(--pillo-foil-color); border-radius: var(--radius-lg); clip-path: var(--vialo-art-clip); filter: var(--filter-pillo-pack); } .vialo-pack { position: relative; }`;
const TREAT: Record<string, string> = {
  baseline: '',
  wrapFilterOff: '.vialo-pack-wrap { filter: none !important; }',
  willChangeFilter: '.vialo-pack-wrap { will-change: filter; }',
  willChangeTransform: '.vialo-pack-wrap { will-change: transform; }',
  translateZ: '.vialo-pack-wrap { transform: translateZ(0); }',
  siblingShadow: SHADOW_SIBLING,
  shineOff: '.vialo-pill.vialo-here::before { animation: none !important; }',
  siblingPlusShineOff: SHADOW_SIBLING + ' .vialo-pill.vialo-here::before { animation: none !important; }',
  all: '*, *::before, *::after { filter: none !important; -webkit-backdrop-filter: none !important; backdrop-filter: none !important; animation: none !important; box-shadow: none !important; transition: none !important; }',
};
for (const [game, selector] of [['wordpill', '[role="group"][aria-label="letters"] button']] as const) {
  test(`DIAG pacing ${game}`, async ({ context }) => {
    test.setTimeout(280_000);
    const results: Record<string, unknown> = {};
    for (const [name, css] of Object.entries(TREAT)) {
      const page = await context.newPage();
      await markPanelsSeen(page);
      await page.goto(`/play/${game}`);
      await page.waitForTimeout(1000);
      if (css) await page.evaluate((c) => { const s = new CSSStyleSheet(); s.replaceSync(c); document.adoptedStyleSheets = [s]; }, css);
      await page.waitForTimeout(300);
      const taps: number[] = [];
      for (let i = 0; i < 4; i += 1) {
        const t = Date.now();
        await page.locator(selector).nth(i + 3).click({ timeout: 20_000 }).catch(() => undefined);
        taps.push(Date.now() - t);
      }
      results[name] = taps.join('/');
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

for (const route of ['/play/wordpill', '/play/sudoku']) {
  test(`DIAG tab order ${route}`, async ({ page }) => {
    await page.addInitScript(() => { try { localStorage.setItem('cueory-promo-seen', String(Date.now())); localStorage.setItem('cueory-signup-popup-seen', String(Date.now())); } catch { /* */ } });
    await page.goto(route);
    await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0, undefined, { timeout: 15_000 }).catch(() => undefined);
    await page.waitForLoadState('networkidle').catch(() => undefined);
    await page.goto(route);
    await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0, undefined, { timeout: 15_000 }).catch(() => undefined);
    await page.waitForLoadState('networkidle').catch(() => undefined);
    const describe = () => page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body || el === document.documentElement) return el ? 'BODY' : 'NULL';
      return `${el.tagName.toLowerCase()}:${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 12)}`;
    });
    const pre = await page.evaluate(() => {
      const controls = [...document.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex], details > summary:first-of-type')];
      const ok = controls.filter((el) => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert]') && el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible');
      return { total: controls.length, eligible: ok.length, dialogOpen: document.querySelectorAll('dialog[open]').length, inert: [...document.querySelectorAll('[inert]')].map((n) => n.tagName.toLowerCase() + '#' + n.id).slice(0, 6), eligibleHead: ok.slice(0, 4).map((n) => (n.getAttribute('aria-label') ?? n.textContent ?? '').trim().slice(0, 18)), eligibleTail: ok.slice(-4).map((n) => (n.getAttribute('aria-label') ?? n.textContent ?? '').trim().slice(0, 18)) };
    });
    const seq: string[] = [];
    for (let i = 0; i < 90; i += 1) {
      await page.keyboard.press('Tab');
      const d = await describe();
      seq.push(d);
      if (d === 'NULL' || d === 'BODY') break;
    }
    const footer = await page.evaluate(() => {
      const nodes = [...document.querySelectorAll('[aria-label="flag or comment"]')];
      return nodes.map((n) => { const chain: string[] = []; for (let a: Element | null = n; a && a !== document.documentElement; a = a.parentElement) { const cs = getComputedStyle(a); if (a.hasAttribute('inert') || a.hasAttribute('hidden') || cs.display === 'none' || cs.visibility !== 'visible' || a.getAttribute('tabindex') !== null) chain.push(`${a.tagName.toLowerCase()}#${a.id}[${a.getAttribute('tabindex')}${a.hasAttribute('inert') ? ' inert' : ''}${a.hasAttribute('hidden') ? ' hidden' : ''} ${cs.display} ${cs.visibility}]`); } return { tag: n.tagName, tabIndex: (n as HTMLElement).tabIndex, rects: n.getClientRects().length, chain }; });
    });
    const compact: string[] = []; for (const s of seq) { if (compact.at(-1)?.replace(/ x\d+$/, '') === s) compact[compact.length - 1] = s + ' x2'; else compact.push(s); }
    throw new Error('DIAGTAB ' + route + ' ' + JSON.stringify({ pre, n: seq.length, seq: seq.join('|'), footer }));
  });
}

test('DIAG anatomy hold release', async ({ page }) => {
  test.setTimeout(240_000);
  await markPanelsSeen(page);
  await page.goto('/preview/anatomy-lab?fixture');
  await page.getByRole('button', { name: 'open the anatomy lab' }).click();
  await expect(page.getByTestId('anatomy-stage')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('slider', { name: /spread structures apart/ })).toBeEnabled({ timeout: 20_000 });
  const drawer = page.getByRole('group', { name: 'panels' }).getByRole('button', { name: 'controls', exact: true });
  if (await drawer.isVisible()) await drawer.click();
  const box = page.getByRole('region', { name: 'controls' });
  const right = box.getByRole('button', { name: 'turn right', exact: true });
  await right.scrollIntoViewIfNeeded();
  const at = (await right.boundingBox())!;
  const vp = page.viewportSize()!;
  const cells: { x: number; y: number; width: number; height: number }[] = [];
  for (let gy = 0; gy < 3; gy += 1) for (let gx = 0; gx < 4; gx += 1) cells.push({ x: (vp.width / 4) * gx, y: (vp.height / 3) * gy, width: vp.width / 4, height: vp.height / 3 });
  const look = async () => { const out: string[] = []; for (const clip of cells) out.push(createHash('sha1').update(await page.screenshot({ clip })).digest('hex').slice(0, 4)); return out; };
  const runs: unknown[] = [];
  for (let i = 0; i < 5; i += 1) {
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(900);
    await page.mouse.up();
    const t0 = Date.now();
    const samples: string[] = [];
    let prev = (await look()).join('');
    for (let k = 0; k < 10; k += 1) {
      await page.waitForTimeout(200);
      const now = (await look()).join('');
      const changed: number[] = [];
      for (let c = 0; c < 12; c += 1) if (now.slice(c * 4, c * 4 + 4) !== prev.slice(c * 4, c * 4 + 4)) changed.push(c);
      samples.push(`${Date.now() - t0}:${changed.join(',') || '-'}`);
      prev = now;
    }
    runs.push(samples.join(' '));
  }
  throw new Error('DIAGHOLD ' + JSON.stringify(runs));
});
