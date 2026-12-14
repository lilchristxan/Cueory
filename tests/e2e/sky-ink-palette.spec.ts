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
          values.push({
            choice, ink,
            preference: root.dataset.theme ?? 'device',
            colorScheme: style.colorScheme,
            page: style.getPropertyValue('--color-page').trim(),
            text: style.getPropertyValue('--color-ink').trim(),
            photo: hero ? getComputedStyle(hero).getPropertyValue('--stage-photo').trim() : '',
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
    }
    expect(samples.restored).toBe(scheme === 'dark' ? '#1c1917' : '#f9f5ef');
  });
}
