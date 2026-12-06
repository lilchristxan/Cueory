import { describe, expect, it } from 'vitest';
import { courseCardTitle, courseCardTitleLines, LOOP_STEPS, loopAriaLabel, stepReadout } from '../../src/scripts/studyloop';

describe('study loop', () => {
  it('has the six approved steps in order', () => {
    expect(LOOP_STEPS.map((step) => step.name)).toEqual(['Watch', 'Practice', 'Quiz', 'Adapt', 'Test', 'Review']);
  });

  it('describes the figure exactly as the approved rendering does', () => {
    expect(loopAriaLabel()).toBe(
      'Study loop, six steps in a circle: 1 Watch a short video, 2 Practice with cards and fill-ins, 3 Quiz with a quick check, 4 Adapt with more on what you missed, 5 Test with a timed set, 6 Review later, then back to Watch',
    );
  });

  it('reads out the step number', () => {
    expect(stepReadout(0)).toBe('Step 1 of 6');
    expect(stepReadout(5)).toBe('Step 6 of 6');
  });

  it('titles the card from the lesson name', () => {
    expect(courseCardTitle('how to study for nursing school', 1)).toBe('Unit 1: How to Study For Nursing School');
  });

  it('splits the title as the rendering does', () => {
    expect(courseCardTitleLines('how to study for nursing school', 1)).toEqual(['Unit 1: How to Study For', 'Nursing School']);
  });
});
