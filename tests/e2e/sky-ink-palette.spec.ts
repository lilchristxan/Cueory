import { expect, test } from '@playwright/test';

// Exercise the real CSS and paired artwork independently of W14's astronomy
// clock. JavaScript is disabled for the page, but Playwright can set the
// contract attribute for each fixture without a running clock replacing it.
test.use({ javaScriptEnabled: false, reducedMotion: 'reduce' });

for (const scheme of ['light', 'dark'] as const) {
  test(`sky ink overrides ${scheme} device and saved choices only when present`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/');
    const samples = await page.evaluate(() => {
      const root = document.documentElement;
      const values = [];
      for (const choice of ['light', 'dark', 'device']) {
        if (choice === 'device') delete root.dataset.theme;
        else root.dataset.theme = choice;
        for (const ink of ['light', 'dark']) {
          root.dataset.skyInk = ink;
          const style = getComputedStyle(root);
          const hero = document.querySelector('.home-stage');
          const photoLayer = document.querySelector('.stage-photo');
          const heading = document.querySelector('#hero-heading');
          const footer = document.querySelector('[data-site-footer]');
          values.push({
            choice, ink,
            preference: root.dataset.theme ?? 'device',
            colorScheme: style.colorScheme,
            page: style.getPropertyValue('--color-page').trim(),
            text: style.getPropertyValue('--color-ink').trim(),
            photo: hero ? getComputedStyle(hero).getPropertyValue('--stage-photo').trim() : '',
            veil: style.getPropertyValue('--veil-alpha').trim(),
            glint: style.getPropertyValue('--explore-glint').trim(),
            headingBacking: heading ? getComputedStyle(heading).backgroundColor : '',
            footerBacking: footer ? getComputedStyle(footer).backgroundColor : '',
            dayOpacity: photoLayer ? getComputedStyle(photoLayer, '::before').opacity : '',
            nightOpacity: photoLayer ? getComputedStyle(photoLayer, '::after').opacity : '',
            fade: photoLayer ? getComputedStyle(photoLayer, '::after').transitionProperty : '',
          });
        }
      }
      delete root.dataset.skyInk;
      return { values, restored: getComputedStyle(root).getPropertyValue('--color-page').trim() };
    });
    for (const sample of samples.values) {
      const evening = sample.ink === 'light';
      expect(sample.preference).toBe(sample.choice);
      expect(sample.colorScheme).toBe(evening ? 'dark' : 'light');
      expect(sample.page).toBe(evening ? '#1c1917' : '#f9f5ef');
      expect(sample.text).toBe(evening ? '#f9f5ef' : '#3e2c23');
      expect(sample.photo).toContain(evening ? 'stage-evening.webp' : 'stage-light.webp');
      expect(Number(sample.veil)).toBe(0.90);
      expect(sample.glint).toContain(evening ? '25%' : '70%');
      const backing = evening ? 'rgba(58, 45, 36, 0.9)' : 'rgba(249, 245, 239, 0.9)';
      expect(sample.headingBacking).toBe(backing);
      expect(sample.footerBacking).toBe(backing);
      expect(sample.dayOpacity).toBe(evening ? '0' : '1');
      expect(sample.nightOpacity).toBe(evening ? '1' : '0');
      expect(sample.fade).toBe('none');
    }
    expect(samples.restored).toBe(scheme === 'dark' ? '#1c1917' : '#f9f5ef');
  });
}

test('living sky scroll entrances keep the text and its backing opaque once revealed', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const result = await page.locator('#daily-games [data-reveal-section]').evaluate((section) => {
    document.documentElement.dataset.skyInk = 'light';
    const element = section as HTMLElement;
    element.dataset.reveal = 'waiting';
    const waiting = getComputedStyle(element).opacity;
    element.dataset.reveal = 'shown';
    const style = getComputedStyle(element);
    return { waiting, opacity: style.opacity, transition: style.transitionProperty };
  });
  expect(result.waiting).toBe('0');
  expect(result.opacity).toBe('1');
  expect(result.transition).toBe('translate');
});


test('decorative artwork fades only when motion is permitted', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const photo = page.locator('.stage-photo');
  const readTransition = () => photo.evaluate((element) => {
    document.documentElement.dataset.skyInk = 'light';
    const style = getComputedStyle(element, '::after');
    return { property: style.transitionProperty, duration: style.transitionDuration };
  });
  expect(await readTransition()).toEqual({ property: 'opacity', duration: '1.2s' });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect((await readTransition()).property).toBe('none');
});


for (const scheme of ['light', 'dark'] as const) {
  test(`pre-state home marker protects ${scheme} device and explicit palettes without JavaScript`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/');
    const samples = await page.evaluate(() => {
      const root = document.documentElement;
      // Simulate W14's SSR marker until the home mount lands on staging.
      // W18 separately checks the actual server-rendered home markup.
      document.body.dataset.livingSky = '';
      delete root.dataset.skyInk;
      const heading = document.querySelector('#hero-heading')!;
      const values = [];
      for (const choice of ['light', 'dark', 'device']) {
        if (choice === 'device') delete root.dataset.theme;
        else root.dataset.theme = choice;
        const style = getComputedStyle(root);
        values.push({
          choice,
          ink: root.dataset.skyInk,
          veil: Number(style.getPropertyValue('--veil-alpha')),
          glint: style.getPropertyValue('--explore-glint').trim(),
          background: getComputedStyle(heading).backgroundColor,
          text: style.getPropertyValue('--color-ink').trim(),
        });
      }
      delete document.body.dataset.livingSky;
      const restored = Number(getComputedStyle(root).getPropertyValue('--veil-alpha'));
      return { values, restored };
    });
    for (const sample of samples.values) {
      const evening = sample.choice === 'dark' || (sample.choice === 'device' && scheme === 'dark');
      expect(sample.ink).toBeUndefined();
      expect(sample.veil).toBe(0.90);
      expect(sample.glint).toContain(evening ? '25%' : '70%');
      expect(sample.background).toBe(evening ? 'rgba(58, 45, 36, 0.9)' : 'rgba(249, 245, 239, 0.9)');
      expect(sample.text).toBe(evening ? '#f9f5ef' : '#3e2c23');
    }
    expect(samples.restored).toBe(scheme === 'dark' ? 0.78 : 0.74);
  });
}


test('exposed home controls have adjacent contrasting focus bands before and after sky state', async ({ page }) => {
  await page.goto('/');
  const root = page.locator('html');
  await root.evaluate((element) => {
    document.body.dataset.livingSky = '';
    delete (element as HTMLElement).dataset.skyInk;
    (element as HTMLElement).dataset.theme = 'light';
  });
  await page.keyboard.press('Tab');
  const control = page.locator('.home-brand');
  await control.focus();
  for (const ink of ['initial', 'light', 'dark'] as const) {
    await root.evaluate((element, ink) => {
      const html = element as HTMLElement;
      if (ink === 'initial') delete html.dataset.skyInk;
      else html.dataset.skyInk = ink;
    }, ink);
    const focus = await control.evaluate((element) => {
      const css = getComputedStyle(element);
      return {
        visible: element.matches(':focus-visible'),
        outline: css.outlineColor,
        width: css.outlineWidth,
        offset: css.outlineOffset,
        shadow: css.boxShadow,
      };
    });
    expect(focus.visible).toBe(true);
    expect(focus.width).toBe('3px');
    expect(focus.offset).toBe('3px');
    expect(focus.outline).toBe(ink === 'light' ? 'rgb(249, 245, 239)' : 'rgb(62, 44, 35)');
    expect(focus.shadow).toContain(ink === 'light' ? 'rgb(28, 25, 23)' : 'rgb(249, 245, 239)');
    expect(focus.shadow).toContain('0px 0px 0px 3px');
  }
});
