import type { Page } from '@playwright/test';

/**
 * Turns the shared "game sounds" switch off before the page loads, so a game page makes no audio context
 * (src/islands/gamesound.ts). Test setup only: CI's WebKit has no audio device, and with sound on each on-screen key or
 * cell press there takes about two seconds, so long share and solve tests ran out of time. Sound itself is covered in
 * game-sounds.spec.ts. Christian approved this for the share specs on 2026-11-29 (as wordpill-input did on 2026-11-28).
 */
export async function silenceGameSound(page: Page) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('cueory-game-settings', JSON.stringify({ highContrast: false, motion: 'device', sound: false }));
    } catch { /* optional storage */ }
  });
}
