// @ts-check
import { defineConfig } from 'astro/config';

import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { kitFormAction, newsletter, site } from './src/config/site.ts';
import { themeHeadScript } from './src/scripts/theme.ts';
import { connectSrc } from './src/islands/supabasecsp.ts';
import { supabaseBuildCheck } from './src/islands/supabasebuildcheck.ts';
import { loadEnv } from 'vite';
import { pruneDraftModelsIntegration } from './src/visuals/prunedrafts.ts';
import { profileScriptsIntegration } from './src/scripts/profilescripts.ts';
import { cspHeaderIntegration } from './src/security/cspheader.ts';

/** The deploy's commit (Cloudflare or GitHub), else git, else 'unknown'. Letters, digits and dashes only. */
function buildId() {
  const fromEnvironment = process.env.WORKERS_CI_COMMIT_SHA ?? process.env.GITHUB_SHA;
  if (fromEnvironment && /^[0-9a-f]{7,64}$/i.test(fromEnvironment)) return fromEnvironment.slice(0, 12);
  try {
    return execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'unknown';
  }
}

// The signup form posts to Kit, so the CSP must allow that one address. Only a valid Kit address (https on kit.com or a
// subdomain, no sign-in details) counts, so a mistaken host can never widen form-action.
const kitForm = kitFormAction(newsletter.formAction);
const formOrigin = kitForm ? ` ${new URL(kitForm).origin}` : '';

// Astro doesn't hash hand-written inline scripts, so allow the theme script by its exact hash.
/** @type {`sha256-${string}`} */
const themeHeadScriptHash = `sha256-${createHash('sha256').update(themeHeadScript).digest('base64')}`;

// Account settings for this build (D-73): Cloudflare Workers Builds sets them as build variables; local builds and CI
// have none, so accounts stay off and connect-src is unchanged. Only PUBLIC_ variables are read.
const publicEnv = loadEnv(process.env.NODE_ENV ?? 'production', process.cwd(), 'PUBLIC_');

// https://astro.build/config
export default defineConfig({
  site: site.url,
  output: 'static',
  trailingSlash: 'never',

  // Bad account settings stop the build before a wrong value can be bundled into the public site (Task 161).
  // cspHeaderIntegration runs last: it copies the pages' finished CSP into dist/_headers (issue #746).
  integrations: [supabaseBuildCheck(publicEnv), react(), pruneDraftModelsIntegration(), profileScriptsIntegration(), cspHeaderIntegration()],

  build: {
    // Keep CSS in files so the content security policy can stay strict.
    inlineStylesheets: 'never',
    // privacy.html is served at /privacy, matching trailingSlash: 'never'.
    format: 'file',
  },

  // Astro adds a per-page Content-Security-Policy <meta> with hashes of its own
  // scripts and styles. Headers that can't go in a <meta> live in public/_headers.
  // After the build, src/security/cspheader.ts adds these directives and every page's hashes to the HTTP header in
  // dist/_headers, because a <meta> policy doesn't cover the theme script that comes before it (issue #746).
  security: {
    csp: {
      directives: [
        "default-src 'self'",
        "img-src 'self' data:",
        "font-src 'self'",
        // Cloudflare Web Analytics beacon, plus this build's one Supabase project when accounts are on (Task 55).
        connectSrc(publicEnv),
        // Lesson videos load from YouTube's cookie-free domain only (D-82).
        "frame-src https://www.youtube-nocookie.com",
        "object-src 'none'",
        "base-uri 'self'",
        `form-action 'self'${formOrigin}`,
      ],
      scriptDirective: {
        // 'wasm-unsafe-eval' lets site search (Pagefind) compile its WebAssembly. It allows WebAssembly only, never
        // JavaScript eval, and scripts still come only from this site (D-49).
        resources: ["'self'", "'wasm-unsafe-eval'", 'https://static.cloudflareinsights.com'],
        hashes: [themeHeadScriptHash],
      },
    },
  },

  vite: {
    // The build's commit, shown to the student and sent with a flag report so a problem can be matched to a deploy.
    define: { 'import.meta.env.PUBLIC_BUILD_ID': JSON.stringify(buildId()) },
    plugins: [tailwindcss()],
  },
});
