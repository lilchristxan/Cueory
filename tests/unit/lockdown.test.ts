import { describe, expect, it } from 'vitest';
import { exitsLine, LOCKDOWN_START, lockdownReduce as r } from '../../src/scripts/lockdown';

describe('lockdown state', () => {
  it('starts off, unused, with no exits', () => {
    expect(LOCKDOWN_START).toEqual({ on: false, away: false, exits: 0, used: false });
    expect(exitsLine(LOCKDOWN_START)).toBeUndefined();
  });
  it('ignores leaving while off', () => {
    expect(r(LOCKDOWN_START, 'left').exits).toBe(0);
  });
  it('counts each trip away once, however many signals arrive', () => {
    let s = r(LOCKDOWN_START, 'on');
    s = r(r(s, 'left'), 'left');
    expect(s).toMatchObject({ away: true, exits: 1 });
    s = r(s, 'return');
    expect(s.away).toBe(false);
    s = r(s, 'left');
    expect(s.exits).toBe(2);
  });
  it('keeps the count and used flag after switching off, and restarts the count for a new sitting', () => {
    let s = r(r(r(LOCKDOWN_START, 'on'), 'left'), 'off');
    expect(s).toMatchObject({ on: false, away: false, exits: 1, used: true });
    expect(exitsLine(s)).toBe('Left the test 1 time');
    s = r(r(s, 'on'), 'left');
    s = r(s, 'return');
    s = r(r(s, 'left'), 'restart');
    expect(s).toMatchObject({ on: true, exits: 0, away: false });
    expect(exitsLine(r(r(s, 'left'), 'return'))).toBe('Left the test 1 time');
  });
  it('words the count', () => {
    expect(exitsLine({ on: true, away: false, exits: 3, used: true })).toBe('Left the test 3 times');
    expect(exitsLine({ on: true, away: false, exits: 0, used: true })).toBe('Left the test 0 times');
  });
});
