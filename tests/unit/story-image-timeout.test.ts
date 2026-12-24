import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createStoryFile,
  formatStoryDiagnostics,
  STORY_ASSET_TIMEOUT_MS,
  StoryStepTracker,
  withTimeout,
  type StoryRenderDiagnostics,
} from '../../src/islands/share';

const never = <T,>() => new Promise<T>(() => undefined);

// Every token the story image reads, as plain sample numbers and names.
const tokens: Record<string, string> = {
  '--color-page': 'page', '--color-ink': 'ink', '--color-ink-soft': 'soft',
  '--font-body': 'body', '--font-display': 'display',
};
for (const name of ['width', 'height', 'logo-width', 'logo-top', 'label-y', 'result-y', 'challenge-y', 'site-y',
  'label-size', 'result-size', 'result-min-size', 'result-max-width', 'result-line-height', 'result-max-lines',
  'challenge-size', 'site-size', 'dark-logo']) tokens[`--share-story-${name}`] = '1';
Object.assign(tokens, {
  '--share-story-display-weight': '500',
  '--share-story-emphasis-weight': '700',
  '--share-story-site-weight': '400',
  '--share-story-result-size': '132',
  '--share-story-result-min-size': '56',
  '--share-story-result-max-width': '880',
  '--share-story-result-line-height': '1.15',
  '--share-story-result-max-lines': '3',
});

function stubPage(
  fontsReady: Promise<unknown>,
  toBlob: (done: (blob: Blob | null) => void) => void = (done) => done(new Blob(['[sample]'])),
) {
  const context = { fillRect: vi.fn(), drawImage: vi.fn(), fillText: vi.fn(), measureText: (text: string) => ({ width: text.length }) };
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: (name: string) => tokens[name] ?? '' }));
  vi.stubGlobal('document', {
    documentElement: {},
    fonts: { ready: fontsReady },
    createElement: () => ({ getContext: () => context, toBlob }),
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('story image never hangs the share flow', () => {
  it('returns null after the timeout when fonts never finish loading', async () => {
    vi.useFakeTimers();
    stubPage(never());
    const image = vi.fn();
    vi.stubGlobal('Image', image);
    let settled: File | null | undefined;
    void createStoryFile({ name: 'pillo', date: 'nov 11', result: '[sample result]' }).then((file) => { settled = file; });
    await vi.advanceTimersByTimeAsync(STORY_ASSET_TIMEOUT_MS - 1);
    expect(settled).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBeNull();
    expect(image).not.toHaveBeenCalled();
  });

  it('returns null after the timeout when the logo image never loads or fails', async () => {
    vi.useFakeTimers();
    stubPage(Promise.resolve());
    // An image whose load and error events never fire.
    vi.stubGlobal('Image', class { onload: unknown = null; onerror: unknown = null; src = ''; });
    let settled: File | null | undefined;
    void createStoryFile({ name: 'pillo', date: 'nov 11', result: '[sample result]' }).then((file) => { settled = file; });
    await vi.advanceTimersByTimeAsync(STORY_ASSET_TIMEOUT_MS - 1);
    expect(settled).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBeNull();
  });

  it('returns null after the total timeout when canvas toBlob never calls back', async () => {
    vi.useFakeTimers();
    stubPage(Promise.resolve(), () => undefined);
    vi.stubGlobal('Image', class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      width = 1;
      height = 1;
      set src(_value: string) { this.onload?.(); }
    });
    let settled: File | null | undefined;
    void createStoryFile({ name: 'pillo', date: 'nov 11', result: '[sample result]' }).then((file) => { settled = file; });
    await vi.advanceTimersByTimeAsync(STORY_ASSET_TIMEOUT_MS);
    expect(settled).toBeNull();
  });

  it('uses one total budget across fonts, logo and wordmark', async () => {
    vi.useFakeTimers();
    const delayedFonts = new Promise<void>((resolve) => setTimeout(resolve, 1500));
    stubPage(delayedFonts);
    vi.stubGlobal('Image', class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      width = 1;
      height = 1;
      set src(_value: string) { setTimeout(() => this.onload?.(), 1500); }
    });
    let settled: File | null | undefined;
    void createStoryFile({
      name: 'pillo',
      date: 'nov 11',
      result: '[sample result]',
      wordmarkPath: '/brand/v1/pillo-wordmark.png',
    }).then((file) => { settled = file; });
    await vi.advanceTimersByTimeAsync(STORY_ASSET_TIMEOUT_MS - 1);
    expect(settled).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBeNull();
  });

  it('clears the total timer after a successful render and an immediate image failure', async () => {
    vi.useFakeTimers();
    stubPage(Promise.resolve());
    vi.stubGlobal('Image', class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      width = 1;
      height = 1;
      set src(_value: string) { this.onload?.(); }
    });
    await expect(createStoryFile({ name: 'pillo', date: 'nov 11', result: '[sample result]' })).resolves.toBeInstanceOf(File);
    expect(vi.getTimerCount()).toBe(0);

    vi.stubGlobal('Image', class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) { this.onerror?.(); }
    });
    await expect(createStoryFile({ name: 'pillo', date: 'nov 11', result: '[sample result]' })).resolves.toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps a value that arrives in time and clears its timer', async () => {
    vi.useFakeTimers();
    await expect(withTimeout(Promise.resolve('ready'), STORY_ASSET_TIMEOUT_MS)).resolves.toBe('ready');
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['', 'bold', '99', '901', '425.5'])('returns null for an invalid canvas font weight (%s)', async (weight) => {
    const token = '--share-story-display-weight';
    const before = tokens[token];
    try {
      tokens[token] = weight;
      stubPage(Promise.resolve());
      const imageLoad = vi.fn();
      vi.stubGlobal('Image', imageLoad);
      await expect(createStoryFile({ name: 'pillo', date: 'nov 11', result: '[sample result]' })).resolves.toBeNull();
      expect(imageLoad).not.toHaveBeenCalled();
    } finally {
      tokens[token] = before!;
    }
  });
  it('waits about four seconds at most', () => {
    expect(STORY_ASSET_TIMEOUT_MS).toBe(4000);
  });

  it('reports the stalled stage and step timings when a step times out', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    // Stall at toBlob after fonts (120ms) and logo (250ms) complete.
    stubPage(new Promise<void>((resolve) => setTimeout(resolve, 120)), () => undefined);
    vi.stubGlobal('Image', class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      width = 1;
      height = 1;
      set src(_value: string) { setTimeout(() => this.onload?.(), 250); }
    });

    let recorded: StoryRenderDiagnostics | undefined;
    let settled: File | null | undefined;
    void createStoryFile(
      { name: 'pillo', date: 'nov 11', result: '[sample result]' },
      { onDiagnostic: (diagnostics) => { recorded = diagnostics; } },
    ).then((file) => { settled = file; });

    await vi.advanceTimersByTimeAsync(STORY_ASSET_TIMEOUT_MS);
    expect(settled).toBeNull();
    expect(recorded).toMatchObject({
      outcome: 'timeout',
      stage: 'toBlob',
      totalMs: STORY_ASSET_TIMEOUT_MS,
      error: 'timed out',
    });
    expect(recorded!.steps.map((step) => step.stage)).toEqual([
      'tokens', 'canvas', 'fonts', 'layout', 'logo', 'drawing',
    ]);
    expect(recorded!.steps.find((step) => step.stage === 'fonts')?.durationMs).toBe(120);
    expect(recorded!.steps.find((step) => step.stage === 'logo')?.durationMs).toBe(250);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('stage=toBlob'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('fonts:120ms'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('logo:250ms'));
    warn.mockRestore();
  });

  it('reports the failing stage on image error and null toBlob, and stays quiet on success', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    stubPage(Promise.resolve());
    vi.stubGlobal('Image', class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) { this.onerror?.(); }
    });
    let errorDiag: StoryRenderDiagnostics | undefined;
    await expect(createStoryFile(
      { name: 'pillo', date: 'nov 11', result: '[sample result]' },
      { onDiagnostic: (d) => { errorDiag = d; } },
    )).resolves.toBeNull();
    expect(errorDiag).toMatchObject({ outcome: 'error', stage: 'logo', error: 'image could not be loaded' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('story image error at stage=logo'));

    warn.mockClear();
    stubPage(Promise.resolve(), (done) => done(null));
    vi.stubGlobal('Image', class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      width = 1;
      height = 1;
      set src(_value: string) { this.onload?.(); }
    });
    let nullDiag: StoryRenderDiagnostics | undefined;
    await expect(createStoryFile(
      { name: 'pillo', date: 'nov 11', result: '[sample result]' },
      { onDiagnostic: (d) => { nullDiag = d; } },
    )).resolves.toBeNull();
    expect(nullDiag).toMatchObject({ outcome: 'null', stage: 'toBlob' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('story image null at stage=toBlob'));

    warn.mockClear();
    stubPage(Promise.resolve());
    let okDiag: StoryRenderDiagnostics | undefined;
    await expect(createStoryFile(
      { name: 'pillo', date: 'nov 11', result: '[sample result]' },
      { onDiagnostic: (d) => { okDiag = d; } },
    )).resolves.toBeInstanceOf(File);
    expect(okDiag?.outcome).toBe('ok');
    expect(okDiag?.steps.map((step) => step.stage)).toEqual([
      'tokens', 'canvas', 'fonts', 'layout', 'logo', 'drawing', 'toBlob',
    ]);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('tracks step durations and formats diagnostic lines', async () => {
    let clock = 100;
    const tracker = new StoryStepTracker(() => clock);
    await tracker.run('fonts', () => { clock += 45; });
    await tracker.run('logo', () => { clock += 180; });
    clock += 30;
    const snapshot = tracker.snapshot('timeout', 'timed out');
    expect(snapshot).toEqual({
      outcome: 'timeout',
      stage: 'logo',
      stageElapsedMs: 210,
      totalMs: 255,
      steps: [
        { stage: 'fonts', durationMs: 45 },
        { stage: 'logo', durationMs: 180 },
      ],
      error: 'timed out',
    });
    expect(formatStoryDiagnostics(snapshot)).toBe(
      '[cueory:share] story image timeout at stage=logo (210ms in stage, 255ms total) error="timed out"; completed=[fonts:45ms, logo:180ms]',
    );
  });
});
