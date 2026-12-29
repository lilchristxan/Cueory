import { describe, expect, it } from 'vitest';
import { HISTORY_LIMIT, canRedo, canUndo, commit, redo, startHistory, undo } from '../../src/islands/diagramhistory';
import { saveAction } from '../../src/islands/diagramsave';

describe('history', () => {
  it('undoes and redoes, and a new change clears redo', () => {
    let h = startHistory(0);
    h = commit(h, 1); h = commit(h, 2);
    expect([h.present, canUndo(h), canRedo(h)]).toEqual([2, true, false]);
    h = undo(h); expect(h.present).toBe(1); expect(canRedo(h)).toBe(true);
    h = redo(h); expect(h.present).toBe(2);
    h = undo(undo(h)); expect(h.present).toBe(0); expect(undo(h)).toBe(h);
    h = commit(h, 9); expect(canRedo(h)).toBe(false);
  });
  it('records nothing for an unchanged value', () => {
    const h = startHistory({ a: 1 });
    expect(commit(h, h.present)).toBe(h);
  });
  it('joins a run of commits that share a key into one step', () => {
    let h = startHistory(0);
    for (const n of [1, 2, 3]) h = commit(h, n, 'nudge:s1');
    expect(h.past).toEqual([0]);
    h = commit(h, 4, 'nudge:s2');
    expect(h.past).toEqual([0, 3]);
    expect(undo(h).present).toBe(3);
  });
  it('keeps only the most recent steps', () => {
    let h = startHistory(0);
    for (let i = 1; i <= HISTORY_LIMIT + 20; i++) h = commit(h, i);
    expect(h.past).toHaveLength(HISTORY_LIMIT);
  });
});

describe('saving (nothing is kept without an account)', () => {
  it('offers sign in to a signed-out student and no save action yet to a signed-in one', () => {
    expect(saveAction(null)).toBe('sign-in');
    expect(saveAction({ signedIn: false })).toBe('sign-in');
    expect(saveAction({ signedIn: true, userId: 'u', email: 'a@b.c' })).toBe('none');
  });
});
