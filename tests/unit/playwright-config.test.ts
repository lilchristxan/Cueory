import { closeSync, fstatSync, openSync, readFileSync } from 'node:fs';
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

  it('has a script that can be run and that gives the browser a free display of its own', () => {
    const { executablePath } = headedFirefoxLaunch({ HEADED_FIREFOX: '1' }, 'linux');
    // One open file for both looks, so the file that is checked is the file that is read.
    const file = openSync(executablePath!, 'r');
    try {
      expect(fstatSync(file).mode & 0o111).not.toBe(0);
      const script = readFileSync(file, 'utf8');
      expect(script.startsWith('#!/bin/sh\n')).toBe(true);
      expect(script).toContain('exec xvfb-run --auto-servernum ');
      expect(script).toContain('"$CUEORY_REAL_BROWSER" "$@"');
    } finally {
      closeSync(file);
    }
  });

  it('is what the firefox-desktop project launches with', () => {
    const project = (config.projects ?? []).find((entry) => entry.name === 'firefox-desktop');
    // The project exists only with ALL_ENGINES=1 (D-48); when it does, it launches as headedFirefoxLaunch says.
    if (project) expect((project.use as { launchOptions?: unknown }).launchOptions).toEqual(headedFirefoxLaunch());
  });
});
