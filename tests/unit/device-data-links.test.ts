import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('device-data links after /progress was retired', () => {
  it('sends the card deck link to /account, where the device-data controls live without sign-in', () => {
    const deck = read('src/islands/CardDeck.tsx');
    expect(deck).toContain('<a href="/account">See or clear them</a>');
    expect(deck).not.toContain('<a href="/profile">See or clear them</a>');
  });

  it('keeps the privacy page link on the page that shows the device-data controls', () => {
    const privacy = read('src/pages/privacy.astro');
    expect(privacy).toContain('<a href="/account">your progress page</a>');
    expect(privacy).not.toContain('href="/progress"');
  });

  it('points the onboarding "see what\u2019s saved on this device" link at /account', () => {
    const onboarding = read('src/islands/Onboarding.tsx');
    expect(onboarding).toContain('<a href="/account">see what\u2019s saved on this device</a>');
    expect(onboarding).not.toContain('<a href="/profile">see what');
  });

  it('mounts the device-data controls on /account outside the sign-in-gated settings', () => {
    const account = read('src/pages/account.astro');
    expect(account).toContain('<DeviceProgressData client:only="react"');
  });

  it('mounts the guest import offer on the profile page, only once the student is signed in', () => {
    const profile = read('src/islands/ProfilePage.tsx');
    expect(profile).toContain("lazy(() => import('./GuestImportOffer.tsx'))");
    const ready = profile.indexOf('{ready && (');
    const offer = profile.indexOf('<GuestImportOffer />');
    expect(ready).toBeGreaterThan(-1);
    expect(offer).toBeGreaterThan(ready);
  });
});
