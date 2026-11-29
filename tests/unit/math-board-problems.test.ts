import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_IDS, checkPump, checkStep, dropsText, factorText, pumpDrops, pumpKey, pumpRate, pumpWorked, rateText, unitLeft, unitsCancel,
  type PracticeSamples, type PumpProblem, type SafeProblem, type StepProblem, type QuizProblem, type SyringeProblem,
} from '../../src/lib/math-board/problems';
import { DEFAULT_ROUNDING } from '../../src/lib/math-board/rounding';
import { BOX_WIDTH, buildSeed } from '../../src/lib/math-board/seed';

const samples = JSON.parse(readFileSync(new URL('../../content/samples/math-practice.json', import.meta.url), 'utf8')) as PracticeSamples;
const step = samples.problems['step-builder'] as StepProblem;
const pump = samples.problems.pump as PumpProblem;

describe('sample content', () => {
  it('is marked as a sample held for nurse review', () => {
    expect(samples.status).toBe('sample');
    expect(samples.label).toMatch(/held for nurse review/);
  });
  it('has the five activities and a page for every module and activity', () => {
    expect(Object.keys(samples.problems).sort()).toEqual([...ACTIVITY_IDS].sort());
    expect(Object.keys(samples.activities).sort()).toEqual([...ACTIVITY_IDS].sort());
    const slugs = new Set(samples.modules.map((m) => m.slug));
    expect(slugs.size).toBe(samples.modules.length);
    expect(samples.pages.length).toBeGreaterThan(0);
    for (const p of samples.pages) {
      expect(slugs.has(p.module)).toBe(true);
      expect(ACTIVITY_IDS).toContain(p.activity);
    }
    const keys = samples.pages.map((p) => `${p.module}/${p.activity}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('every problem names its own activity, has its order (or chart) and a scratch with a valid circle', () => {
    for (const id of ACTIVITY_IDS) {
      const p = samples.problems[id];
      expect(p.activity).toBe(id);
      if (id !== 'is-this-safe') expect(p.order.length).toBeGreaterThan(0); // that page shows the chart and MAR instead
      expect(p.scratch.lines.length).toBeGreaterThan(0);
      expect(p.scratch.circle).toBeLessThan(p.scratch.lines.length);
    }
  });
  it('the sample answers are internally consistent', () => {
    const quiz = samples.problems.quiz as QuizProblem;
    expect(quiz.rightIndex).toBeLessThan(quiz.choices.length);
    for (const c of quiz.crossed) expect(c).not.toBe(quiz.rightIndex);
    const safe = samples.problems['is-this-safe'] as SafeProblem;
    expect(safe.rightIndex).toBeLessThan(safe.options.length);
    const syr = samples.problems['measure-it'] as SyringeProblem;
    expect(syr.targetV).toBeGreaterThan(0);
    expect(syr.targetV).toBeLessThanOrEqual(100);
    expect(step.tray.some((t) => t.id === step.rightFactor)).toBe(true);
    expect(step.units).toContain(step.unit);
  });
  it('carries no raw html other than strong', () => {
    const text = JSON.stringify(samples).replace(/<\/?strong>/g, '');
    expect(text).not.toMatch(/<[a-z]/i);
  });
});

describe('step builder', () => {
  const right = factorText(step.tray.find((t) => t.id === step.rightFactor)!.factor);
  it('cancels the unit of the right tile and leaves the other', () => {
    const f = step.tray.find((t) => t.id === step.rightFactor)!.factor;
    const flipped = step.tray.find((t) => t.id === 'flipped')!.factor;
    expect(unitsCancel(step.given, f)).toBe(true);
    expect(unitsCancel(step.given, flipped)).toBe(false);
    expect(unitLeft(step.given, f)).toBe('mL');
    expect(unitLeft(step.given, undefined)).toBeNull();
    expect(right).toContain('5 mL');
  });
  it('judges idle, right and wrong', () => {
    expect(checkStep(step, { placedId: null, typed: '', unit: step.unit }, DEFAULT_ROUNDING)).toBe('idle');
    expect(checkStep(step, { placedId: step.rightFactor, typed: '10', unit: step.unit }, DEFAULT_ROUNDING)).toBe('right');
    // A malformed number is not marked wrong: the student is asked to check its format.
    expect(checkStep(step, { placedId: step.rightFactor, typed: '1,0', unit: step.unit }, DEFAULT_ROUNDING)).toBe('format');
    expect(checkStep(step, { placedId: 'flipped', typed: '10', unit: step.unit }, DEFAULT_ROUNDING)).toBe('wrong');
    expect(checkStep(step, { placedId: step.rightFactor, typed: '20', unit: step.unit }, DEFAULT_ROUNDING)).toBe('wrong');
    expect(checkStep(step, { placedId: step.rightFactor, typed: '10', unit: 'mg' }, DEFAULT_ROUNDING)).toBe('wrong');
  });
});

describe('pump worked lines follow the rounding settings', () => {
  it('whole-number drops: 31.25 is shown and explained as 31, and 31 is accepted', () => {
    const w = pumpWorked(pump, DEFAULT_ROUNDING);
    expect(w.gttLine).toContain('31.25 → 31 gtt/min');
    expect(w.feedRight).toContain('31 drops a minute');
    expect(w.drop).toContain('whole number');
    expect(checkPump(pump, { rate: '125', gtt: '31' }, DEFAULT_ROUNDING)).toBe('right');
  });
  it('nearest-tenth drops: shows and explains 31.3, accepts 31.3 and not 31', () => {
    const tenth = { ...DEFAULT_ROUNDING, gtt: 'tenth' as const };
    const w = pumpWorked(pump, tenth);
    expect(w.gttLine).toContain('31.25 → 31.3 gtt/min');
    expect(w.feedRight).toContain('31.3 drops a minute');
    expect(w.feedRight).not.toContain(' 31 drops');
    expect(w.drop).toContain('nearest tenth');
    expect(checkPump(pump, { rate: '125', gtt: '31.3' }, tenth)).toBe('right');
    expect(checkPump(pump, { rate: '125', gtt: '31' }, tenth)).toBe('gtt');
  });
  it('the shown rate follows the mL/hr setting too', () => {
    const tenth = { ...DEFAULT_ROUNDING, mlhr: 'tenth' as const };
    expect(pumpWorked(pump, tenth).feedRight).toContain('125.0 mL/hr');
    expect(checkPump(pump, { rate: '125.0', gtt: '31' }, tenth)).toBe('right');
  });
});

describe('pump', () => {
  it('works out mL per hour and drops per minute', () => {
    expect(pumpRate(pump)).toBeCloseTo(pump.volume / pump.hours, 9);
    expect(pumpDrops(pump)).toBeCloseTo((pump.volume / pump.hours) * pump.dropFactor / 60, 9);
  });
  it('judges both answers the course way', () => {
    const rate = rateText(pump, DEFAULT_ROUNDING);
    const gtt = dropsText(pump, DEFAULT_ROUNDING);
    expect(checkPump(pump, { rate: '', gtt: '' }, DEFAULT_ROUNDING)).toBe('idle');
    expect(checkPump(pump, { rate, gtt }, DEFAULT_ROUNDING)).toBe('right');
    expect(checkPump(pump, { rate: '1', gtt }, DEFAULT_ROUNDING)).toBe('rate');
    expect(checkPump(pump, { rate, gtt: '1' }, DEFAULT_ROUNDING)).toBe('gtt');
    expect(checkPump(pump, { rate: '1', gtt: '1' }, DEFAULT_ROUNDING)).toBe('both');
  });
  it('the keypad takes digits, one point, six characters at most', () => {
    expect(pumpKey('', '.')).toBe('0.');
    expect(pumpKey('1.5', '.')).toBe('1.5');
    expect(pumpKey('0', '7')).toBe('7');
    expect(pumpKey('123456', '7')).toBe('123456');
    expect(pumpKey('12', '<')).toBe('1');
    expect(pumpKey('12', 'C')).toBe('');
    expect(pumpKey('1', 'x')).toBe('1');
  });
});

describe('sample handwriting placement', () => {
  it('puts each line beside the box and circles the chosen line', () => {
    for (const id of ACTIVITY_IDS) {
      const { lines, loops } = buildSeed(id, samples.problems[id].scratch);
      expect(lines).toHaveLength(samples.problems[id].scratch.lines.length);
      expect(lines[0]!.x).toBeGreaterThan(BOX_WIDTH[id]);
      expect(loops).toHaveLength(1);
      expect(loops[0]!.w).toBeGreaterThan(0);
    }
  });
  it('draws no loop when the circled line does not exist', () => {
    expect(buildSeed('quiz', { lines: [{ t: 'x', c: 0 }], circle: 4 }).loops).toHaveLength(0);
  });
});
