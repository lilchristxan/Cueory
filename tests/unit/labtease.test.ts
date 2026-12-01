import { describe, expect, it } from 'vitest';
import {
  LAST_STEP,
  REST_TICKS,
  Readiness,
  SWEEP_START,
  TALL_SETS,
  WIDE_SETS,
  advance,
  chooseSet,
  frameName,
  frameUrl,
  loadOrder,
  pictureToKeep,
  nextSweep,
  stepText,
  stepToShow,
  type Sweep,
} from '../../src/scripts/labtease';

describe('home anatomy lab teaser: the automatic sweep', () => {
  it('goes out to the last step, rests, comes back to the first, rests, and starts again', () => {
    let sweep: Sweep = SWEEP_START;
    const steps: number[] = [];
    for (let tick = 0; tick < (LAST_STEP + REST_TICKS) * 2 + 3; tick += 1) {
      sweep = advance(sweep);
      steps.push(sweep.step);
    }
    expect(steps.slice(0, LAST_STEP)).toEqual(Array.from({ length: LAST_STEP }, (_, i) => i + 1));
    expect(steps.slice(LAST_STEP, LAST_STEP + REST_TICKS)).toEqual(Array(REST_TICKS).fill(LAST_STEP));
    expect(steps[LAST_STEP + REST_TICKS]).toBe(LAST_STEP - 1);
    expect(steps[LAST_STEP * 2 + REST_TICKS - 1]).toBe(0);
    expect(steps[(LAST_STEP + REST_TICKS) * 2]).toBe(1);
    expect(Math.min(...steps)).toBe(0);
    expect(Math.max(...steps)).toBe(LAST_STEP);
  });
});

describe('home anatomy lab teaser: which picture shows', () => {
  it('names one file per step, two digits, in the folder of its set', () => {
    expect(frameName(0)).toBe('00');
    expect(frameName(7)).toBe('07');
    expect(frameName(LAST_STEP)).toBe('36');
    expect(frameUrl(WIDE_SETS[1], 12)).toBe('/images/home/anatomy-spread/wide-3840/12.webp');
    expect(frameUrl(TALL_SETS[0], 0)).toBe('/images/home/anatomy-spread/tall-1080/00.webp');
  });

  it('never names a file past the ends', () => {
    expect(frameName(-4)).toBe('00');
    expect(frameName(999)).toBe('36');
    expect(frameName(2.6)).toBe('03');
  });

  it('fetches every step once, in step order', () => {
    expect(loadOrder()).toEqual(Array.from({ length: LAST_STEP + 1 }, (_, i) => i));
  });

  it('says how far along the slider is', () => {
    expect(stepText(0)).toBe('0%');
    expect(stepText(18)).toBe('50%');
    expect(stepText(LAST_STEP)).toBe('100%');
  });
});

describe('home anatomy lab teaser: the frame sets', () => {
  it('keeps the shapes of the approved pictures (wide 1200:666, tall 4:5) in both sizes', () => {
    for (const [small, big] of [WIDE_SETS, TALL_SETS]) {
      expect(big.width).toBe(small.width * 2);
      expect(Math.abs(big.height - small.height * 2)).toBeLessThanOrEqual(1);
    }
    for (const set of WIDE_SETS) expect(set.width / set.height).toBeCloseTo(1200 / 666, 2);
    for (const set of TALL_SETS) expect(set.width / set.height).toBeCloseTo(4 / 5, 4);
    expect(WIDE_SETS.map((set) => set.width)).toEqual([1920, 3840]);
    expect(TALL_SETS.map((set) => [set.width, set.height])).toEqual([[1080, 1350], [2160, 2700]]);
  });

  it('chooses the 4K wide set only for a wide, sharp screen', () => {
    const wide = { orientation: 'wide' as const, saveData: false };
    expect(chooseSet({ ...wide, stageWidth: 2560, devicePixelRatio: 1 }).name).toBe('wide-3840');
    expect(chooseSet({ ...wide, stageWidth: 1440, devicePixelRatio: 2 }).name).toBe('wide-3840');
    expect(chooseSet({ ...wide, stageWidth: 2560, devicePixelRatio: 2 }).name).toBe('wide-3840');
    expect(chooseSet({ ...wide, stageWidth: 1440, devicePixelRatio: 1 }).name).toBe('wide-1920');
    expect(chooseSet({ ...wide, stageWidth: 1280, devicePixelRatio: 1.5 }).name).toBe('wide-1920');
  });

  it('keeps a phone on its side, however sharp, on the small wide set', () => {
    expect(chooseSet({ orientation: 'wide', stageWidth: 844, devicePixelRatio: 3, saveData: false }).name).toBe('wide-1920');
    expect(chooseSet({ orientation: 'wide', stageWidth: 999, devicePixelRatio: 3, saveData: false }).name).toBe('wide-1920');
  });

  it('never fetches the big set when the visitor asked to save data', () => {
    expect(chooseSet({ orientation: 'wide', stageWidth: 2560, devicePixelRatio: 2, saveData: true }).name).toBe('wide-1920');
    expect(chooseSet({ orientation: 'tall', stageWidth: 600, devicePixelRatio: 3, saveData: true }).name).toBe('tall-1080');
  });

  it('chooses the tall sets by the stage width times the pixel ratio', () => {
    expect(chooseSet({ orientation: 'tall', stageWidth: 340, devicePixelRatio: 3, saveData: false }).name).toBe('tall-1080');
    expect(chooseSet({ orientation: 'tall', stageWidth: 340, devicePixelRatio: 2, saveData: false }).name).toBe('tall-1080');
    expect(chooseSet({ orientation: 'tall', stageWidth: 540, devicePixelRatio: 3, saveData: false }).name).toBe('tall-2160');
    expect(chooseSet({ orientation: 'tall', stageWidth: 340, devicePixelRatio: 1, saveData: false }).name).toBe('tall-1080');
  });

  it('only ever picks a set of the orientation asked for', () => {
    for (const orientation of ['wide', 'tall'] as const) {
      for (const stageWidth of [0, 300, 900, 1500, 3000]) {
        for (const devicePixelRatio of [1, 2, 3]) {
          for (const saveData of [false, true]) {
            expect(chooseSet({ orientation, stageWidth, devicePixelRatio, saveData }).orientation).toBe(orientation);
          }
        }
      }
    }
  });

  it('falls back to the small set for measurements that are not numbers', () => {
    expect(chooseSet({ orientation: 'wide', stageWidth: Number.NaN, devicePixelRatio: 2, saveData: false }).name).toBe('wide-1920');
    expect(chooseSet({ orientation: 'tall', stageWidth: 400, devicePixelRatio: Number.NaN, saveData: false }).name).toBe('tall-1080');
  });
});

describe('home anatomy lab teaser: readiness', () => {
  it('knows which pictures are ready, and counts them', () => {
    const readiness = new Readiness();
    expect(readiness.isReady(0)).toBe(false);
    readiness.markReady(0);
    readiness.markReady(1);
    readiness.markReady(1);
    expect(readiness.isReady(1)).toBe(true);
    expect(readiness.isReady(2)).toBe(false);
    expect(readiness.readyCount).toBe(2);
  });

  it('passes over a picture that failed, but never shows it', () => {
    const readiness = new Readiness();
    readiness.markFailed(3);
    expect(readiness.isReady(3)).toBe(false);
    expect(readiness.isSettled(3)).toBe(true);
    readiness.markReady(3);
    expect(readiness.isReady(3)).toBe(true);
    readiness.markFailed(3);
    expect(readiness.isReady(3)).toBe(true);
  });

  it('holds the automatic sweep at a step until the next picture is ready', () => {
    const readiness = new Readiness();
    readiness.markReady(0);
    expect(nextSweep(SWEEP_START, readiness)).toBeNull();
    readiness.markReady(1);
    expect(nextSweep(SWEEP_START, readiness)).toEqual({ step: 1, direction: 1, rest: 0 });
  });

  it('lets the sweep rest and turn round at an end without waiting for anything new', () => {
    const readiness = new Readiness();
    readiness.markReady(LAST_STEP);
    const resting: Sweep = { step: LAST_STEP, direction: -1, rest: 3 };
    expect(nextSweep(resting, readiness)).toEqual({ step: LAST_STEP, direction: -1, rest: 2 });
  });

  it('keeps the sweep moving past a picture that failed for good', () => {
    const readiness = new Readiness();
    readiness.markFailed(1);
    expect(nextSweep(SWEEP_START, readiness)?.step).toBe(1);
  });

  it('shows a chosen step only once its picture is ready', () => {
    const readiness = new Readiness();
    expect(stepToShow(10, readiness)).toBeNull();
    readiness.markReady(10);
    expect(stepToShow(10, readiness)).toBe(10);
    expect(stepToShow(999, readiness)).toBeNull();
    readiness.markReady(LAST_STEP);
    expect(stepToShow(999, readiness)).toBe(LAST_STEP);
    expect(stepToShow(-3, readiness)).toBeNull();
  });
});

describe('home anatomy lab teaser: taking over the first picture', () => {
  it('keeps the picture the browser chose', () => {
    const chosen = frameUrl(WIDE_SETS[0], 0);
    expect(pictureToKeep(chosen, frameUrl(WIDE_SETS[1], 0))).toBe(chosen);
  });

  it('uses the script\'s own pick when the lazy picture has not chosen yet, never the other orientation', () => {
    // Safari, 1 December 2026: the <source> was dropped before the lazy <img> had chosen, so the tall fallback loaded
    // on a wide screen.
    const pick = frameUrl(WIDE_SETS[0], 0);
    expect(pictureToKeep('', pick)).toBe(pick);
    expect(pictureToKeep('', pick)).not.toContain('/tall-');
  });
});
