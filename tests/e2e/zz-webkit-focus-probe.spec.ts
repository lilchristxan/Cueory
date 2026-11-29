// TEMPORARY diagnostic for the WebKit focus-off-screen failures (a11y-sweep on the math pages).
// Lives only on the throwaway branch task-tests/webkit-focus-probe (test-only PR into main, never merged).
// It fails on purpose so the GitHub reporter prints the measurements.
import { expect, test, type Page } from '@playwright/test';

const cases = [
  { route: '/learn/math/worksheet', ids: ['ws-2', 'ws-8'] },
  { route: '/learn/math/oral-meds/practice/pump', ids: ['mb-gtt'] },
];

async function snap(page: Page, id: string, label: string) {
  return page.evaluate(({ id, label }) => {
    const el = document.getElementById(id);
    const active = document.activeElement as HTMLElement | null;
    const r = el?.getBoundingClientRect();
    const vv = window.visualViewport;
    const chain: string[] = [];
    for (let n = el?.parentElement; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      const scrolls = n.scrollHeight > n.clientHeight + 1 && /(auto|scroll|hidden|clip)/.test(cs.overflowY);
      const notable = scrolls || cs.position === 'fixed' || cs.position === 'sticky' || cs.transform !== 'none' || cs.overflowY !== 'visible' || cs.contain !== 'none';
      if (notable) chain.push(`${n.tagName.toLowerCase()}${n.id ? '#' + n.id : ''}.${[...n.classList].slice(0, 2).join('.')} pos=${cs.position} ovy=${cs.overflowY} tf=${cs.transform === 'none' ? '-' : 'yes'} sh=${n.scrollHeight} ch=${n.clientHeight} st=${n.scrollTop}`);
    }
    const se = document.scrollingElement as HTMLElement | null;
    return {
      label,
      active: active ? `${active.tagName.toLowerCase()}#${active.id}` : null,
      rect: r ? [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] : null,
      inner: [innerWidth, innerHeight],
      vv: vv ? [Math.round(vv.width), Math.round(vv.height), Math.round(vv.offsetTop), vv.scale] : null,
      scrollY: Math.round(scrollY),
      scrolling: se ? `${se.tagName} sh=${se.scrollHeight} ch=${se.clientHeight} st=${se.scrollTop}` : null,
      htmlOv: getComputedStyle(document.documentElement).overflowY + '/' + getComputedStyle(document.body).overflowY,
      chain,
      log: (window as unknown as { __probe?: string[] }).__probe?.slice(-12) ?? [],
    };
  }, { id, label });
}

for (const { route, ids } of cases) {
  test(`probe ${route}`, async ({ page, browserName }) => {
    test.skip(browserName !== 'webkit', 'WebKit diagnostic only');
    await page.addInitScript(() => {
      const log: string[] = [];
      (window as unknown as { __probe: string[] }).__probe = log;
      const t0 = performance.now();
      const at = () => Math.round(performance.now() - t0);
      document.addEventListener('focusin', (e) => {
        const t = e.target as HTMLElement;
        log.push(`${at()} focusin ${t.tagName.toLowerCase()}#${t.id} top=${Math.round(t.getBoundingClientRect().top)} y=${Math.round(scrollY)}`);
      }, true);
      document.addEventListener('scroll', (e) => {
        const t = e.target as HTMLElement | Document;
        const name = t instanceof Document ? 'doc' : `${t.tagName.toLowerCase()}.${t.className}`.slice(0, 40);
        log.push(`${at()} scroll ${name} y=${Math.round(scrollY)}`);
      }, true);
      window.addEventListener('resize', () => log.push(`${at()} resize ${innerWidth}x${innerHeight}`));
    });
    await page.goto(route);
    await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0, undefined, { timeout: 15_000 });
    await page.waitForTimeout(500);
    const out: unknown[] = [];
    for (const id of ids) {
      let reached = false;
      for (let i = 0; i < 120 && !reached; i++) {
        await page.keyboard.press('Tab');
        reached = await page.evaluate((id) => document.activeElement?.id === id, id);
      }
      out.push({ id, reached });
      if (!reached) continue;
      out.push(await snap(page, id, 'right after Tab'));
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      out.push(await snap(page, id, 'after 2 frames'));
      await page.waitForTimeout(400);
      out.push(await snap(page, id, 'after 400 ms'));
      await page.evaluate((id) => document.getElementById(id)?.scrollIntoView({ block: 'nearest' }), id);
      await page.waitForTimeout(100);
      out.push(await snap(page, id, 'after scripted scrollIntoView'));
    }
    expect(JSON.stringify(out, null, 1), `${test.info().project.name} ${route} probe`).toBe('see message');
  });
}
