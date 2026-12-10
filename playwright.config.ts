import { defineConfig, devices } from '@playwright/test';

export function playwrightPort(env: NodeJS.ProcessEnv = process.env): number {
  const value = env.PLAYWRIGHT_PORT;
  if (!value) return 4322;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 4322;
}

const port = playwrightPort();

// Safari's engine (WebKit) and Firefox run only when CI sets ALL_ENGINES=1, which it does on pull requests into `main`
// (D-48). Without it these projects don't exist, so ordinary pull requests and `npm run test:e2e` stay Chromium only.
const allEngines = process.env.ALL_ENGINES === '1';
// The accessibility scan (axe) takes about 30 s per page in WebKit on a Mac, which is the whole default test limit, so
// the engine projects get a longer limit. Only the time allowed changes; no assertion is skipped or loosened.
const engineTimeout = 90_000;

export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    // Page copies at every step are the slow part of a recording: about a fifth of the time in Chromium (50 game tests:
    // 121 s with them, 93 s without) and, together with the pictures, about 0.8 s per tap in WebKit. A test that fails
    // still leaves pictures, the list of steps, the console and the network.
    trace: { mode: 'retain-on-failure', snapshots: false },
    // The offline service worker (tests/e2e/offline.spec.ts turns it back on) would answer requests before a test's
    // page.route() sees them, so every other test runs without one.
    serviceWorkers: 'block',
  },
  // Phone 390 × 844, tablet 820 × 1180 and desktop 1440 × 900 in Chromium on every pull request (D-48). On Release
  // pull requests WebKit (phone and desktop) and Firefox (desktop) join them. Firefox has no phone emulation.
  projects: [
    { name: 'phone', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } } },
    { name: 'phone-evening', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 }, colorScheme: 'dark' } },
    {
      name: 'tablet',
      use: { ...devices['Desktop Chrome'], viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true },
    },
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    ...(allEngines
      ? [
          { name: 'webkit-phone', timeout: engineTimeout, use: { ...devices['iPhone 14'], viewport: { width: 390, height: 844 } } },
          { name: 'webkit-desktop', timeout: engineTimeout, use: { ...devices['Desktop Safari'], viewport: { width: 1440, height: 900 } } },
          {
            name: 'firefox-desktop',
            timeout: engineTimeout,
            // CI runs Firefox headed under Xvfb (HEADED_FIREFOX=1) because headless Firefox has no WebGL.
            use: { ...devices['Desktop Firefox'], viewport: { width: 1440, height: 900 }, headless: process.env.HEADED_FIREFOX !== '1' },
          },
        ]
      : []),
  ],
  webServer: {
    // Serves the already-built dist/ folder. Run `npm run build` first.
    // --ignore-lock: Playwright owns this server; don't clash with a dev's own preview.
    // Builds with the explicit draft flag (the anatomy lab's fixture is left out of a plain build), then serves dist/.
    // The fixture build is not a release artifact. Its subprocess must not inherit a main-PR
    // release context, or the production postbuild gate would correctly reject draft GLBs.
    // The outer CI `npm run build` still inherits GitHub's main/ref variables and is audited.
    command: `env -u GITHUB_EVENT_NAME -u GITHUB_BASE_REF -u GITHUB_REF CUEORY_ANATOMY_DRAFTS=1 npm run build && npx astro preview --port ${port} --ignore-lock`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI,
  },
});
