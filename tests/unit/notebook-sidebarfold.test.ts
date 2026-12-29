import { describe, expect, it } from 'vitest';
import { foldLabel, isOpen, pageKey, sectionKey, toggleFold, unfold } from '../../src/islands/notebook/sidebarfold';

describe('sidebar fold state', () => {
  it('starts open and toggles closed and open', () => {
    const key = sectionKey('fundamentals');
    expect(isOpen(new Set(), key)).toBe(true);
    const closed = toggleFold(new Set(), key);
    expect(isOpen(closed, key)).toBe(false);
    expect(isOpen(toggleFold(closed, key), key)).toBe(true);
  });

  it('keeps notebooks and pages apart and does not mutate its input', () => {
    const start = new Set<string>();
    const next = toggleFold(start, pageKey('a'));
    expect(start.size).toBe(0);
    expect(isOpen(next, pageKey('a'))).toBe(false);
    expect(isOpen(next, sectionKey('a'))).toBe(true);
    expect(isOpen(next, pageKey('b'))).toBe(true);
  });

  it('unfold opens only the keys given, and returns the same set when nothing is folded', () => {
    const folded = new Set([sectionKey('x'), pageKey('p'), pageKey('q')]);
    const after = unfold(folded, [sectionKey('x'), pageKey('p')]);
    expect([...after]).toEqual([pageKey('q')]);
    const open = new Set<string>();
    expect(unfold(open, [pageKey('p')])).toBe(open);
  });

  it('names the button for what it will do', () => {
    expect(foldLabel(true, 'Fundamentals')).toBe('Collapse Fundamentals');
    expect(foldLabel(false, 'Med-surg I')).toBe('Expand Med-surg I');
  });
});
