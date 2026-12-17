import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { firefox } from '@playwright/test';
import { describe, expect, it } from 'vitest';
import config, { headedFirefoxLaunch } from '../../playwright.config';

// A config-level storageState with origins breaks every JavaScript-disabled test in Firefox (Playwright restores
// localStorage by running script in the origin). Seed storage per test with an init script instead (tests/e2e/clock.ts).
describe('playwright config', () => {
  it('has no global storageState', () => {
    expect((config.use as Record<string, unknown>).storageState).toBeUndefined();
    for (const project of config.projects ?? []) {
      expect((project.use as Record<string, unknown> | undefined)?.storageState).toBeUndefined();
    }
  });
});

// CI runs Firefox with real windows (headless Firefox has no WebGL). Two workers on one virtual screen take the pointer
// and the keyboard focus from each other's pages, so each headed Firefox is started on a screen of its own.
describe('headed Firefox', () => {
  it('is left alone unless CI asks for real windows on Linux', () => {
    expect(headedFirefoxLaunch({}, 'linux')).toEqual({});
    expect(headedFirefoxLaunch({ HEADED_FIREFOX: '0' }, 'linux')).toEqual({});
    expect(headedFirefoxLaunch({ HEADED_FIREFOX: '1' }, 'darwin')).toEqual({});
    expect(headedFirefoxLaunch({ HEADED_FIREFOX: '1' }, 'win32')).toEqual({});
  });

  it('starts through the own-display script, with the bundled Firefox and the rest of the environment passed on', () => {
    const launch = headedFirefoxLaunch({ HEADED_FIREFOX: '1', PATH: '/usr/bin', UNSET: undefined }, 'linux');
    expect(launch.executablePath).toMatch(/[\\/]scripts[\\/]firefox-own-display\.sh$/);
    expect(launch.env).toEqual({ HEADED_FIREFOX: '1', PATH: '/usr/bin', CUEORY_REAL_BROWSER: firefox.executablePath() });
  });

  // The script is run for real, with stand-ins for the X server and the browser, so the test needs neither.
  describe('the own-display script', () => {
    const script = headedFirefoxLaunch({ HEADED_FIREFOX: '1' }, 'linux').executablePath!;
    // Answers the way Xvfb does with -displayfd: the display number on the pipe it was given, once it is ready.
    const server = [
      '#!/bin/sh',
      'echo "$*" >"$STAND_IN/server-args"',
      'if ( : >&3 ) 2>/dev/null || ( : >&4 ) 2>/dev/null; then : >"$STAND_IN/server-holds-the-pipes"; fi',
      'trap \': >"$STAND_IN/server-stopped"; exit 0\' TERM',
      'echo 42 >&9',
      'exec 9>&-',
      'while :; do sleep 0.05; done',
    ];
    // Answers on pipe 4 what it hears on pipe 3, as a browser that Playwright drives would.
    const browser = [
      '#!/bin/sh',
      'echo "$DISPLAY" >"$STAND_IN/browser-display"',
      'echo "$*" >"$STAND_IN/browser-args"',
      'read -r heard <&3 && echo "heard $heard" >&4',
      'exit 7',
    ];

    function run(serverLines: string[], env: Record<string, string> = {}) {
      const dir = mkdtempSync(join(tmpdir(), 'cueory-own-display-'));
      writeFileSync(join(dir, 'Xvfb'), `${serverLines.join('\n')}\n`, { mode: 0o755 });
      writeFileSync(join(dir, 'browser'), `${browser.join('\n')}\n`, { mode: 0o755 });
      writeFileSync(join(dir, 'said'), 'ping\n');
      const said = openSync(join(dir, 'said'), 'r');
      try {
        const result = spawnSync(script, ['-profile', 'somewhere', '-juggler-pipe'], {
          env: { PATH: `${dir}:${process.env.PATH}`, STAND_IN: dir, CUEORY_REAL_BROWSER: join(dir, 'browser'), ...env },
          // Pipes 3 and 4 are the two Playwright drives a browser through.
          stdio: ['ignore', 'pipe', 'pipe', said, 'pipe'],
          timeout: 20_000,
        });
        const read = (name: string) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8').trim() : null);
        return {
          status: result.status,
          errors: String(result.stderr),
          answered: String(result.output[4] ?? ''),
          display: read('browser-display'),
          browserArgs: read('browser-args'),
          serverArgs: read('server-args'),
          serverHoldsThePipes: existsSync(join(dir, 'server-holds-the-pipes')),
          serverStopped: existsSync(join(dir, 'server-stopped')),
        };
      } finally {
        closeSync(said);
        rmSync(dir, { recursive: true, force: true });
      }
    }

    it('starts the browser on the display the server names, with its arguments, its pipes and its exit status', () => {
      const ran = run(server);
      expect(ran.errors).toBe('');
      expect(ran.display).toBe(':42');
      expect(ran.browserArgs).toBe('-profile somewhere -juggler-pipe');
      expect(ran.answered).toBe('heard ping\n');
      expect(ran.status).toBe(7);
    });

    it('lets the server pick a free display, keeps the pipes from it, and stops it when the browser has gone', () => {
      const ran = run(server);
      expect(ran.serverArgs).toMatch(/^-displayfd 9 -screen 0 \d+x\d+x24 /);
      expect(ran.serverHoldsThePipes).toBe(false);
      expect(ran.serverStopped).toBe(true);
    });

    it('says so and starts no browser when the server does not start', () => {
      const ran = run(['#!/bin/sh', 'exit 1']);
      expect(ran.status).toBe(69);
      expect(ran.errors).toContain('Xvfb did not start');
      expect(ran.display).toBeNull();
    });

    it('says so when it is not told which browser to start', () => {
      const ran = run(server, { CUEORY_REAL_BROWSER: '' });
      expect(ran.status).toBe(64);
      expect(ran.errors).toContain('CUEORY_REAL_BROWSER is not set');
      expect(ran.serverArgs).toBeNull();
    });
  });

  it('is what the firefox-desktop project launches with', () => {
    const project = (config.projects ?? []).find((entry) => entry.name === 'firefox-desktop');
    // The project exists only with ALL_ENGINES=1 (D-48); when it does, it launches as headedFirefoxLaunch says.
    if (project) expect((project.use as { launchOptions?: unknown }).launchOptions).toEqual(headedFirefoxLaunch());
  });
});
