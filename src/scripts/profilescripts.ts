/**
 * Build step for /profile: parks the page's script files so no browser fetches them before /profile-redirect.js has
 * decided whether the visitor is signed in (src/scripts/profileredirect.ts explains why and starts them again).
 * Inline scripts are untouched, so the page's CSP hashes stay the same.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const MODULE_FILE = /<script type="module" src="(\/_astro\/[^"]+)"><\/script>/g;

export function parkModuleScripts(html: string): string {
  const parked = html.replace(MODULE_FILE, '<script type="text/plain" data-module-src="$1"></script>');
  if (/<script\b[^>]*\ssrc="\/_astro\//.test(parked)) {
    throw new Error('/profile: a script file is written in a way parkModuleScripts does not know');
  }
  return parked;
}

export function profileScriptsIntegration() {
  return {
    name: 'cueory-profile-scripts',
    hooks: {
      'astro:build:done': ({ dir }: { dir: URL }) => {
        const file = fileURLToPath(new URL('profile.html', dir));
        writeFileSync(file, parkModuleScripts(readFileSync(file, 'utf8')));
      },
    },
  };
}
