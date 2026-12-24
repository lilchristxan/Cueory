import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { builtPages, settleProfileRedirect } from './built-pages';
import { isEveningProject } from './projects';
import { markGameRulesSeen } from './clock';

test.beforeEach(async ({ page }) => { await markGameRulesSeen(page); });

/**
 * Task 74: audit every built HTML page, including 404 and preview pages.
 * `npm run verify` builds `dist/` before Playwright starts. Pagefind's own
 * fragments and Astro assets aren't pages, so they are not part of the sweep.
 */
const missingPage = '/a11y-sweep-page-does-not-exist';
const pages = builtPages(missingPage);
const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];
// The anatomy lab opens by itself and then fills the window: the site header, skip link and footer are hidden on purpose
// (src/styles/anatomy-lab.css), so the skip-link and page-wide Tab walk cannot apply while it is open. The lab's own
// keyboard order, focus and 44 px targets are covered by tests/e2e/anatomy-lab-*.spec.ts; this sweep still checks the
// status, the single h1 and axe for it. If the lab cannot open, the page is ordinary again and gets every check.
const labRoutes = new Set(['/preview/anatomy-lab', '/anatomy']);

/**
 * Task 129: wait until every Astro island has hydrated (Astro removes `ssr` from an `astro-island` once it has), and
 * until the page's own requests have settled, so the Tab audit's snapshot sees the same controls the Tab walk meets.
 * Islands that render only in the browser (learn mode, questions, Label it) can otherwise appear after the snapshot.
 * Fails with the route rather than passing silently. Pages with no islands return at once.
 */
async function waitForIslands(page: Page, route: string): Promise<void> {
  try {
    await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0, undefined, {
      timeout: 10_000,
    });
  } catch {
    throw new Error(`${route}: islands did not finish loading within 10 s`);
  }
  // Questions and Label it fetch their sample JSON after hydrating; let those requests finish too.
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {
    throw new Error(`${route}: network requests did not settle within 10 s`);
  });
}

/**
 * On macOS WebKit, ordinary Tab follows the host's text-controls-only setting.
 * Option+Tab is Safari's full keyboard-navigation chord. Keep ordinary Tab for
 * every other engine and host so this remains the same user-path audit there.
 */
function isMacOSWebKit(browserName: string): boolean {
  return process.platform === 'darwin' && browserName === 'webkit';
}

function waitsForWebKitFocusScroll(browserName: string): boolean {
  return browserName === 'webkit';
}

function keyboardNavigationKey(browserName: string): 'Tab' | 'Alt+Tab' {
  return isMacOSWebKit(browserName) ? 'Alt+Tab' : 'Tab';
}

async function tabAudit(
  page: Page,
  key = 'Tab',
  waitForNativeFocusScroll = false,
  afterTab?: (count: number) => Promise<void>,
): Promise<{ problems: string[]; signupFocusTimeline?: unknown[] }> {
  const problems: string[] = [];
  let signupFocusTimeline: unknown[] | undefined;
  const selector = 'a[href], button, input, select, textarea, [tabindex], details > summary:first-of-type';

  // Save each element's UNFOCUSED appearance. A permanent outline must not
  // count as a keyboard focus indicator if it looks identical when focused.
  const eligible = await page.evaluate((query) => {
    const controls = [...document.querySelectorAll<HTMLElement>(query)];
    const registry = {
      ids: new WeakMap<HTMLElement, number>(),
      elements: new Map<number, HTMLElement>(),
      nextId: controls.length,
    };
    const isReachable = (el: HTMLElement) => {
      // Links inside a closed <details> are in the page but no browser tabs to them: only its summary is a stop.
      const closedDetails = el.closest('details:not([open])');
      if (closedDetails && !(el.matches('summary') && el.parentElement === closedDetails)) return false;
      return el.tabIndex >= 0 &&
      !el.matches(':disabled') &&
      !el.closest('[inert]') &&
      el.getClientRects().length > 0 &&
      getComputedStyle(el).visibility === 'visible';
    };

    const eligible = controls.flatMap((el, index) => {
      if (!isReachable(el)) return [];
      registry.ids.set(el, index);
      registry.elements.set(index, el);
      // A native radio group is one Tab stop, even with several radio inputs.
      if (el instanceof HTMLInputElement && el.type === 'radio' && el.name) {
        const group = controls.filter(
          (peer): peer is HTMLInputElement =>
            peer instanceof HTMLInputElement &&
            peer.type === 'radio' &&
            peer.name === el.name &&
            peer.form === el.form &&
            isReachable(peer),
        );
        if (el !== (group.find((peer) => peer.checked) ?? group[0])) return [];
      }
      const style = getComputedStyle(el);
      return [{
        index,
        label: el.id ? '#' + el.id : el.getAttribute('aria-label') ?? el.tagName.toLowerCase() + '[' + index + ']',
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        outlineColor: style.outlineColor,
        outlineOffset: style.outlineOffset,
        boxShadow: style.boxShadow,
      }];
    });
    (window as Window & { __cueoryTabAudit?: typeof registry }).__cueoryTabAudit = registry;
    return eligible;
  }, selector);

  const seen = new Set<number>();
  // Long game pages need more than a small fixed number of Tab presses.
  // Roving-tabindex widgets count only their active (tabIndex >= 0) cell.
  const maxTabs = Math.max(24, eligible.length * 3 + 20);
  let firstIndex: number | null = null;
  let lastIndex: number | null = null;
  let lastVisibleFocus = false;
  let sameElementTabs = 0;
  let finished = false;

  const readFocused = () => page.evaluate(({ query, baselines }) => {
    const el = document.activeElement;
    if (!(el instanceof HTMLElement) || el === document.body || el === document.documentElement) return null;

    const candidates = [...document.querySelectorAll<HTMLElement>(query)];
    const state = (window as Window & {
      __cueoryTabAudit?: {
        ids: WeakMap<HTMLElement, number>;
        elements: Map<number, HTMLElement>;
        nextId: number;
      };
    }).__cueoryTabAudit;
    const inTabSelector = candidates.includes(el);
    let index = state?.ids.get(el);
    if (index === undefined && state && inTabSelector) {
      index = state.nextId++;
      state.ids.set(el, index);
      state.elements.set(index, el);
    }
    const stableIndex = index ?? -1;
    const previous = baselines.find((control) => control.index === stableIndex);
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();

    // rgb(0, 0, 0) is opaque black, NOT alpha zero. Only rgba has
    // a comma-separated alpha component in this browser.
    const color = style.outlineColor;
    const transparent = color === 'transparent' ||
      (color.startsWith('rgba(') && Number.parseFloat(color.slice(color.lastIndexOf(',') + 1)) === 0);
    const outlineIsVisible = style.outlineStyle !== 'none' &&
      Number.parseFloat(style.outlineWidth) > 0 && !transparent;
    const outlineChanged = !previous ||
      style.outlineStyle !== previous.outlineStyle ||
      style.outlineWidth !== previous.outlineWidth ||
      style.outlineColor !== previous.outlineColor ||
      style.outlineOffset !== previous.outlineOffset;
    const shadowChanged = style.boxShadow !== 'none' && style.boxShadow !== previous?.boxShadow;

    return {
      index: stableIndex,
      inTabSelector,
      name: el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''),
      inputType: el instanceof HTMLInputElement ? el.type : null,
      visibleFocus: (el.matches(':focus-visible') || (el instanceof HTMLInputElement && ['date', 'time', 'datetime-local', 'month', 'week'].includes(el.type) && el.matches(':focus-within'))) && ((outlineIsVisible && outlineChanged) || shadowChanged),
      inViewport: rect.width > 0 && rect.height > 0 &&
        rect.top < innerHeight && rect.bottom > 0 &&
        rect.left < innerWidth && rect.right > 0,
    };
  }, { query: selector, baselines: eligible });

  const readSignupFocus = (stage: string) => page.evaluate((stageName) => {
    const input = document.querySelector<HTMLInputElement>('#signup-email');
    if (!input) return { stage: stageName, missing: true };
    const rectOf = (element: Element) => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
    };
    const reveal = input.closest('#signup')?.querySelector<HTMLElement>('[data-reveal-section]');
    const scrollChain = [] as { tag: string; id?: string; className?: string; overflowX: string; overflowY: string; scrollLeft: number; scrollTop: number; scrollWidth: number; scrollHeight: number; clientWidth: number; clientHeight: number; rect: ReturnType<typeof rectOf> }[];
    for (let ancestor = input.parentElement; ancestor; ancestor = ancestor.parentElement) {
      const style = getComputedStyle(ancestor);
      if (!['auto', 'scroll', 'hidden', 'clip'].includes(style.overflowX) && !['auto', 'scroll', 'hidden', 'clip'].includes(style.overflowY)) continue;
      scrollChain.push({
        tag: ancestor.tagName.toLowerCase(),
        id: ancestor.id || undefined,
        className: ancestor.getAttribute('class') || undefined,
        overflowX: style.overflowX,
        overflowY: style.overflowY,
        scrollLeft: ancestor.scrollLeft,
        scrollTop: ancestor.scrollTop,
        scrollWidth: ancestor.scrollWidth,
        scrollHeight: ancestor.scrollHeight,
        clientWidth: ancestor.clientWidth,
        clientHeight: ancestor.clientHeight,
        rect: rectOf(ancestor),
      });
    }
    const revealStyle = reveal ? getComputedStyle(reveal) : undefined;
    return {
      stage: stageName,
      time: performance.now(),
      activeElement: document.activeElement === input ? '#signup-email' : document.activeElement instanceof HTMLElement ? `${document.activeElement.tagName.toLowerCase()}${document.activeElement.id ? `#${document.activeElement.id}` : ''}` : null,
      viewport: { width: innerWidth, height: innerHeight, scrollX, scrollY },
      root: { scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight, clientWidth: document.documentElement.clientWidth, clientHeight: document.documentElement.clientHeight },
      input: rectOf(input),
      signup: input.closest('#signup') ? rectOf(input.closest('#signup')!) : undefined,
      reveal: reveal ? { state: reveal.dataset.reveal || 'unset', rect: rectOf(reveal), opacity: revealStyle?.opacity, translate: revealStyle?.translate, transform: revealStyle?.transform } : undefined,
      scrollChain,
    };
  }, stage);

  for (let step = 0; step < maxTabs; step++) {
    await page.keyboard.press(key);
    let focused = await readFocused();

    // WebKit can report the newly focused control before its native focus
    // scroll is painted. Wait only for that same control to enter the
    // viewport; no scripted scroll is performed, and focus loss still fails.
    if (waitForNativeFocusScroll && focused && !focused.inViewport) {
      const expectedIndex = focused.index;
      const observesSignup = focused.name === 'input#signup-email';
      const beforeSignupFocus = observesSignup ? await readSignupFocus('before-native-focus-wait') : undefined;
      if (observesSignup) {
        // Observational only: the callback reads state on the next frame and never focuses, scrolls, or changes styles.
        await page.evaluate(() => {
          requestAnimationFrame(() => {
            const input = document.querySelector<HTMLInputElement>('#signup-email');
            if (!input) return;
            const rect = input.getBoundingClientRect();
            const reveal = input.closest('#signup')?.querySelector<HTMLElement>('[data-reveal-section]');
            const revealStyle = reveal ? getComputedStyle(reveal) : undefined;
            (window as Window & { __signupFocusRaf?: unknown }).__signupFocusRaf = {
              stage: 'request-animation-frame',
              time: performance.now(),
              activeElement: document.activeElement === input ? '#signup-email' : document.activeElement instanceof HTMLElement ? `${document.activeElement.tagName.toLowerCase()}${document.activeElement.id ? `#${document.activeElement.id}` : ''}` : null,
              viewport: { width: innerWidth, height: innerHeight, scrollX, scrollY },
              input: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height },
              reveal: reveal ? { state: reveal.dataset.reveal || 'unset', opacity: revealStyle?.opacity, translate: revealStyle?.translate, transform: revealStyle?.transform } : undefined,
            };
          });
        });
      }
      await page.waitForFunction(({ query, expectedIndex }) => {
        const el = document.activeElement;
        if (!(el instanceof HTMLElement)) return true;
        const candidates = [...document.querySelectorAll<HTMLElement>(query)];
        const registry = (window as Window & {
          __cueoryTabAudit?: { ids: WeakMap<HTMLElement, number> };
        }).__cueoryTabAudit;
        // expectedIndex is the registered identity, not the element's current
        // selector position: temporary controls can shift that position.
        if (!candidates.includes(el) || registry?.ids.get(el) !== expectedIndex) return true;
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 &&
          rect.top < innerHeight && rect.bottom > 0 &&
          rect.left < innerWidth && rect.right > 0;
      }, { query: selector, expectedIndex }, { timeout: 250 }).catch((error: unknown) => {
        if (!String(error).includes('Timeout')) throw error;
      });
      const settled = await readFocused();
      if (observesSignup) {
        const afterSignupFocus = await readSignupFocus('after-native-focus-wait');
        const rafSignupFocus = await page.evaluate(() => (window as Window & { __signupFocusRaf?: unknown }).__signupFocusRaf);
        if (beforeSignupFocus && afterSignupFocus) signupFocusTimeline = [beforeSignupFocus, rafSignupFocus, afterSignupFocus].filter(Boolean);
      }
      if (!settled || settled.index !== expectedIndex) {
        problems.push(focused.name + ': native focus scroll did not retain its target');
      }
      focused = settled;
    }

    // Chrome may move focus into the browser chrome at the end, or wrap it to
    // the first stop. Neither counts as success until all eligible controls
    // were visited.
    if (!focused) {
      finished = true;
      break;
    }
    if (firstIndex !== null && focused.index === firstIndex && seen.size > 1 &&
        eligible.every((control) => seen.has(control.index))) {
      finished = true;
      break;
    }
    if (firstIndex === null) firstIndex = focused.index;

    sameElementTabs = focused.index === lastIndex ? sameElementTabs + 1 : 0;
    // Date/time inputs have multiple native subfields: on the final segment
    // Chromium may not match :focus-visible on the host while the selected
    // subfield itself still has native focus. Preserve a demonstrated earlier
    // indicator for this SAME input; never excuse a missing first indicator.
    const nativeSegment = focused.index === lastIndex &&
      ['date', 'time', 'datetime-local', 'month', 'week'].includes(focused.inputType ?? '');
    const hasIndicator: boolean = focused.visibleFocus || (nativeSegment && lastVisibleFocus);
    lastIndex = focused.index;
    lastVisibleFocus = hasIndicator;

    // At the last stop Chromium moves focus into the browser's own interface (activeElement is null above) or wraps
    // round, but Firefox, which has no such interface under Playwright, leaves focus on the last control however often
    // Tab is pressed. Once every eligible control has been visited, a few more presses on the same control are the end
    // of the page, not a stuck focus. (Date inputs repeat for their segments, at most 2 extra; 4 leaves room.)
    // Before every control has been reached, a repeated stop is still reported as stuck.
    if (sameElementTabs >= 4 && eligible.every((control) => seen.has(control.index) || control.index === focused.index)) {
      seen.add(focused.index);
      finished = true;
      break;
    }

    if (sameElementTabs > 8) {
      problems.push(focused.name + ': keyboard focus did not advance after repeated Tab presses');
      break;
    }

    seen.add(focused.index);
    if (!focused.inTabSelector) problems.push(focused.name + ': focus target not in the page tab-order elements');
    if (!hasIndicator) problems.push(focused.name + ': keyboard focus has no visible outline');
    if (!focused.inViewport) problems.push(focused.name + ': focus is outside the visible viewport');
    await afterTab?.(step + 1);
  }

  if (!seen.size) problems.push('Tab did not reach an interactive element');
  const stillReachable = await page.evaluate((ids) => {
    const state = (window as Window & {
      __cueoryTabAudit?: { elements: Map<number, HTMLElement> };
    }).__cueoryTabAudit;
    const isReachable = (el: HTMLElement) => {
      const closedDetails = el.closest('details:not([open])');
      if (closedDetails && !(el.matches('summary') && el.parentElement === closedDetails)) return false;
      return el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert]') &&
        el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible';
    };
    return ids.filter((id) => {
      const element = state?.elements.get(id);
      return !!element && element.isConnected && isReachable(element);
    });
  }, eligible.map((control) => control.index));
  const missing = eligible.filter((control) => stillReachable.includes(control.index) && !seen.has(control.index));
  if (missing.length) {
    problems.push('Tab did not reach ' + missing.length + ' eligible controls: ' +
      missing.map((control) => control.label).join(', '));
  }
  if (!finished) problems.push('Tab traversal did not finish within ' + maxTabs + ' presses');
  return { problems, signupFocusTimeline };
}

test('tab audit keeps control identity when a temporary button enters and leaves the tab order', async ({ page, browserName }) => {
  // appearance: none, as every button on the site has once it is styled. WebKit drops box-shadow from a control that
  // keeps its native look (RenderTheme::adjustStyle clears it; WebKit bug 240635), so a bare button's shadow ring
  // would really be invisible there and the audit would rightly report it.
  await page.setContent(`
    <style>
      button { appearance: none; }
      #first:focus-visible { outline: 3px solid rgb(255, 0, 0); }
      #second { outline: 3px solid rgb(255, 0, 0); }
      #second:focus-visible { outline: 3px solid rgb(255, 0, 0); box-shadow: 3px 0 0 rgb(0, 0, 255); }
      #third { outline: 3px solid rgb(255, 0, 0); box-shadow: 3px 0 0 rgb(0, 0, 255); }
      #third:focus-visible { outline: 3px solid rgb(255, 0, 0); box-shadow: 4px 0 0 rgb(0, 255, 0); }
    </style>
    <button id="first">first</button>
    <button id="second">second</button>
    <button id="third">third</button>
  `);
  await page.locator('#second').evaluate((element) => {
    const button = element as HTMLButtonElement & { __realRect?: () => DOMRect };
    const realRect = button.getBoundingClientRect.bind(button);
    let focusedAt: number | undefined;
    button.addEventListener('focus', () => { focusedAt = performance.now(); });
    button.getBoundingClientRect = () => {
      const rect = realRect();
      if (focusedAt !== undefined && performance.now() - focusedAt < 80) {
        return new DOMRect(rect.x, innerHeight + 20, rect.width, rect.height);
      }
      return rect;
    };
  });

  let temporary: Locator | undefined;
  const result = await tabAudit(page, keyboardNavigationKey(browserName), true, async (count) => {
    if (count === 1) {
      await page.locator('#second').evaluate((second) => {
        const close = document.createElement('button');
        close.id = 'temporary-close';
        close.textContent = 'close';
        second.before(close);
      });
      temporary = page.locator('#temporary-close');
    }
    if (count === 4) await temporary?.evaluate((button) => button.remove());
  });

  expect(result.problems).toEqual([]);
});

test.describe('Task 74: full-site accessibility sweep', () => {
  for (const route of pages) {
    test(`${route}: axe, heading, skip link and keyboard focus`, async ({ page, browserName }, testInfo) => {
      // Task 94 audits the Evening palette. This test checks precisely the
      // requested three viewports, not a duplicate fourth phone project.
      test.skip(isEveningProject(testInfo), 'Evening palette is Task 94');
      await page.addInitScript(() => {
        // The separate promo tests cover its focus behavior. Suppress it here
        // so a timed popup cannot interrupt a long keyboard traversal.
        try { localStorage.setItem('cueory-promo-seen', String(Date.now())); localStorage.setItem('cueory-signup-popup-seen', String(Date.now())); } catch { /* storage unavailable */ }
      });

      const problems: string[] = [];
      const webkitFocusScroll = waitsForWebKitFocusScroll(browserName);
      const tabKey = keyboardNavigationKey(browserName);
      const response = await page.goto(route);
      await settleProfileRedirect(page, route);
      await waitForIslands(page, route);
      const expectedStatus = route === missingPage ? 404 : 200;
      if (response?.status() !== expectedStatus) {
        problems.push(`HTTP status: expected ${expectedStatus}, received ${response?.status() ?? 'none'}`);
      }
      const headings = await page.locator('h1').count();
      if (headings !== 1) problems.push(`Expected one h1; found ${headings}`);
      const labOpen = labRoutes.has(route)
        && await page.waitForSelector('html.lab-open', { state: 'attached', timeout: 20_000 }).then(() => true, () => false);

      const skip = page.locator('a[href="#main"]', { hasText: 'skip to content' });
      const main = page.locator('main#main');
      if (labOpen) {
        // Open lab: no skip link or page-wide Tab walk (see labRoutes).
      } else if (await skip.count() !== 1 || await main.count() !== 1) {
        problems.push('Missing or duplicated skip link / main#main target');
      } else {
        await page.keyboard.press(tabKey);
        if (!(await skip.evaluate((el) => el === document.activeElement))) {
          problems.push('Skip link is not first in the keyboard tab order');
        } else {
          if (!(await skip.isVisible())) problems.push('Focused skip link is not visible');
          await page.keyboard.press('Enter');
          const hash = await page.evaluate(() => location.hash);
          if (hash !== '#main') problems.push(`Skip link did not navigate to #main (hash: ${hash})`);
        }
      }

      // Reset navigation after the skip-link check, so the tab sweep starts
      // at the first interactive element rather than halfway down the page.
      const tabResult = labOpen
        ? { problems: [] as string[], signupFocusTimeline: undefined }
        : await (async () => {
          await page.goto(route);
          await settleProfileRedirect(page, route);
          await waitForIslands(page, route);
          return tabAudit(page, tabKey, webkitFocusScroll);
        })();
      problems.push(...tabResult.problems);

      // Pages loop decorative animations for ever (the /learn study loop fades its centre labels in and out). Axe measures
      // text contrast as drawn at that instant, so a label caught mid-fade failed one run in a while for no reason in the
      // page. A visitor who asks for reduced motion gets the finished, still version of those pieces, so scan that state.
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const results = await new AxeBuilder({ page }).withTags(axeTags).analyze();
      for (const violation of results.violations) {
        const targets = violation.nodes.flatMap((node) => node.target).join(', ');
        problems.push(`axe ${violation.id}: ${violation.help} (${targets})`);
      }

      if (tabResult.signupFocusTimeline && tabResult.problems.includes('input#signup-email: focus is outside the visible viewport')) {
        try {
          await testInfo.attach('signup-focus-timeline.json', {
            body: JSON.stringify(tabResult.signupFocusTimeline, null, 2),
            contentType: 'application/json',
          });
        } catch {
          // The original accessibility finding below remains authoritative if diagnostics cannot attach.
        }
      }

      // One failure per page, with *every* finding in the assertion output.
      // Do not mark failures as fixed or alter pages in this auditing task.
      expect(problems, `${testInfo.project.name} ${route}: accessibility findings`).toEqual([]);
    });
  }
});


test.describe('keyboard traversal regression cases', () => {
  test('repeated native date-control stops do not skip buttons after the date', async ({ page }) => {
    await page.setContent(
      // The same two rules as global.css: a native date input keeps focus on an inner field, so only :focus-within matches it in WebKit.
      '<style>:focus-visible, input[type="date"]:focus-within { outline: 2px solid black; }</style>' +
      '<label for="exam-date">exam date</label><input id="exam-date" type="date">' +
      '<button id="save">save</button><button id="skip">skip</button>',
    );
    await page.evaluate(() => {
      const date = document.querySelector<HTMLInputElement>('#exam-date')!;
      let internalTabs = 0;
      date.addEventListener('keydown', (event) => {
        // Model two additional internal segments on top of Chromium's native
        // date-input behavior: activeElement remains the same input.
        if (event.key === 'Tab' && !event.shiftKey && internalTabs < 2) {
          event.preventDefault();
          internalTabs++;
        }
      });
      for (const id of ['save', 'skip']) {
        document.getElementById(id)!.addEventListener('focus', (event) => {
          (event.currentTarget as HTMLElement).dataset.visited = 'yes';
        });
      }
    });

    expect((await tabAudit(page)).problems).toEqual([]);
    await expect(page.locator('#save')).toHaveAttribute('data-visited', 'yes');
    await expect(page.locator('#skip')).toHaveAttribute('data-visited', 'yes');
  });

  test('opaque outline without a focus change is not a focus indicator', async ({ page }) => {
    await page.setContent(
      '<style>button { outline: 2px solid black; }</style>' +
      '<button id="always-outlined">always outlined</button><button>next</button>',
    );
    expect((await tabAudit(page)).problems.some((problem) =>
      problem.includes('#always-outlined: keyboard focus has no visible outline'))).toBe(true);
  });

  test('changing only the outline offset gives a visible keyboard focus indicator', async ({ page }) => {
    await page.setContent(
      '<style>button { outline: 2px solid black; outline-offset: 0px; }' +
      'button:focus-visible { outline-offset: 4px; }</style>' +
      '<button id="offset-only">offset changes on focus</button><button>next</button>',
    );
    expect((await tabAudit(page)).problems).toEqual([]);
  });

  test('a transparent focus outline does not count as visible', async ({ page }) => {
    await page.setContent(
      '<style>:focus-visible { outline: 2px solid transparent; }</style>' +
      '<button id="transparent-outline">transparent</button><button>next</button>',
    );
    expect((await tabAudit(page)).problems.some((problem) =>
      problem.includes('#transparent-outline: keyboard focus has no visible outline'))).toBe(true);
  });

  test('a genuine keyboard trap reports the controls that were not reached', async ({ page }) => {
    await page.setContent(
      '<style>:focus-visible { outline: 2px solid black; }</style>' +
      '<button id="trapped">first</button><button id="later">later</button>',
    );
    await page.evaluate(() => {
      document.getElementById('trapped')!.addEventListener('keydown', (event) => {
        if (event.key === 'Tab') event.preventDefault();
      });
    });

    const { problems } = await tabAudit(page);
    expect(problems.some((message) => message.includes('keyboard focus did not advance'))).toBe(true);
    expect(problems.some((message) => message.includes('did not reach') && message.includes('#later'))).toBe(true);
  });
});
