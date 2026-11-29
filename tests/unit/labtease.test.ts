import { describe, expect, it } from 'vitest';
import { LAST_STEP, REST_TICKS, SHEET_COLUMNS, SHEET_ROWS, SWEEP_START, advance, sheetOffset, stepText, type Sweep } from '../../src/scripts/labtease';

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
  it('has a picture on the sheet for every step', () => {
    expect(SHEET_COLUMNS * SHEET_ROWS).toBeGreaterThanOrEqual(LAST_STEP + 1);
  });

  it('slides the sheet one picture per step, row by row', () => {
    expect(sheetOffset(0)).toEqual({ x: -0, y: -0 });
    expect(sheetOffset(1).x).toBeCloseTo(-100 / SHEET_COLUMNS);
    expect(sheetOffset(SHEET_COLUMNS).x).toBeCloseTo(0);
    expect(sheetOffset(SHEET_COLUMNS).y).toBeCloseTo(-100 / SHEET_ROWS);
    expect(sheetOffset(LAST_STEP).x).toBeCloseTo(0);
    expect(sheetOffset(LAST_STEP).y).toBeCloseTo(-(6 / SHEET_ROWS) * 100);
  });

  it('never slides past the sheet', () => {
    expect(sheetOffset(-4)).toEqual(sheetOffset(0));
    expect(sheetOffset(999)).toEqual(sheetOffset(LAST_STEP));
  });

  it('says how far along the slider is', () => {
    expect(stepText(0)).toBe('0%');
    expect(stepText(18)).toBe('50%');
    expect(stepText(LAST_STEP)).toBe('100%');
  });
});
