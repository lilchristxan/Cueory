// TEMPORARY PROBE, never merged. Runs the Firefox project three ways: on the shared screen (as before #1540),
// through #1540's xvfb-run script, and through the new own-display script (what playwright.config.ts says).
import { fileURLToPath } from 'node:url';
import { firefox } from '@playwright/test';
import base from './playwright.config';

const mode = process.env.PROBE_MODE ?? 'own';
const passed = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined));
const launch =
  mode === 'shared'
    ? {}
    : mode === 'xvfb-run'
      ? {
          executablePath: fileURLToPath(new URL('./scripts/probe/own-display-1540.sh', import.meta.url)),
          env: { ...passed, CUEORY_REAL_BROWSER: firefox.executablePath() },
        }
      : undefined;

export default {
  ...base,
  // The probe starts the preview server once itself.
  webServer: undefined,
  retries: 0,
  reporter: 'list',
  projects: (base.projects ?? []).map((project) =>
    project.name === 'firefox-desktop' && launch !== undefined ? { ...project, use: { ...project.use, launchOptions: launch } } : project,
  ),
};
