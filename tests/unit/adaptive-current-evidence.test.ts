import { describe, expect, it } from 'vitest';
import { conceptStatus, nextQuestion } from '../../src/islands/adaptive';
import type { AdaptiveAttempt, AdaptiveQuestion } from '../../src/islands/adaptive';

const bank: AdaptiveQuestion[] = [
  { id: 'shape-1', concept: 'shapes', level: 1 },
  { id: 'shape-2', concept: 'shapes', level: 2 },
  { id: 'shape-3', concept: 'shapes', level: 3 },
];
const right = (level: number): AdaptiveAttempt => ({ questionId: 'shape-' + level, right: true });
const wrong = (level: number): AdaptiveAttempt => ({ questionId: 'shape-' + level, right: false });
const promoted = [right(1), right(1), right(2), right(2)];
const status = (attempts: AdaptiveAttempt[]) => conceptStatus(bank, attempts)[0]?.status;

describe('current level-3 evidence', () => {
  it('requires an answer at the earned level rather than an earlier fallback', () => {
    const attempts = [right(3), ...promoted];
    expect(status(attempts)).toBe('getting there');
    expect(status([...attempts, right(3)])).toBe('got it');
  });

  it('requires fresh confirmation after a miss and re-promotion', () => {
    const attempts = [...promoted, right(3), wrong(3), right(2), right(2)];
    expect(status(attempts)).toBe('getting there');
    expect(status([...attempts, right(3)])).toBe('got it');
  });

  it('invalidates confirmation on a lower-level fallback miss too', () => {
    const attempts = [...promoted, right(3), wrong(1), right(2), right(2)];
    expect(status(attempts)).toBe('getting there');
    expect(status([...attempts, right(3)])).toBe('got it');
  });

  it('preserves confirmation after correct fallback practice', () => {
    expect(status([...promoted, right(3), right(1)])).toBe('got it');
  });

  it('does not change the last-five selection rule', () => {
    expect(nextQuestion(bank, promoted, 0)?.id).toBe('shape-3');
    expect(nextQuestion(bank, [...promoted, right(3)], 0)).toBeUndefined();
  });
});
