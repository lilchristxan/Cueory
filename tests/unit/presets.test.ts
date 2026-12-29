import { describe, expect, it } from 'vitest';
import { PRESETS } from '../../src/islands/question-shell/presets';
import type { SurfaceId } from '../../src/islands/question-shell/types';

const mathSurfaces: readonly SurfaceId[] = ['math-practice', 'math-pretest', 'math-case'];
const pageSurfaces: readonly SurfaceId[] = [
  'questions', 'unit-pretest', 'learn', 'review', 'fill-in', 'cards', 'organizer-sort',
  'quiz-taker', 'fill-in-practice', 'label-it', 'pretest-lockdown', 'adaptive',
];

// List non-math calculator exceptions with their reason when one is approved.
const calculatorExceptions: Partial<Record<SurfaceId, string>> = {};

describe('question shell presets', () => {
  it('provides exactly one preset per study surface', () => {
    expect(Object.keys(PRESETS).sort()).toEqual([...mathSurfaces, ...pageSurfaces].sort());
  });

  it.each(mathSurfaces)('uses the full board on %s', surface => {
    expect(PRESETS[surface]).toMatchObject({
      layout: 'full',
      features: { calculator: {}, tachyyy: 'stopwatch', fullscreen: true },
    });
  });

  it.each(pageSurfaces)('keeps %s on the page layout without full-layout controls', surface => {
    const { layout, features } = PRESETS[surface];
    expect(layout).toBe('page');
    expect(features.fullscreen).toBe(false);
    if (features.calculator !== false) expect(calculatorExceptions[surface]).toBeTruthy();
  });

  it.each([...mathSurfaces, ...pageSurfaces])('enables the shared board and question controls on %s', surface => {
    expect(PRESETS[surface].features).toMatchObject({
      board: true,
      hideTools: true,
      readAloud: true,
      bookmark: true,
      flag: 'form',
    });
  });

  it('preserves cross-out and timing defaults for the reference surfaces', () => {
    expect(PRESETS['math-practice'].features).toMatchObject({ tachyyy: 'stopwatch', crossOut: true });
    expect(PRESETS.questions.features).toMatchObject({ tachyyy: 'stopwatch', crossOut: true });
    expect(PRESETS.cards.features).toMatchObject({ tachyyy: false, crossOut: false });
  });

  it('uses the learning page preset for adaptive sessions', () => {
    expect(PRESETS.adaptive).toMatchObject({
      layout: 'page',
      features: { tachyyy: 'stopwatch', fullscreen: false, crossOut: false },
    });
  });
});
