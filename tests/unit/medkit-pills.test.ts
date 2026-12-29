import { describe, expect, it } from 'vitest';
import { CUP_CAP_TABLETS, EMPTY_TRAY, cupHalves, halvesFor, halvesText, tabletsFor, trayFromHalves, trayReduce, type TrayAction, type TrayState } from '../../src/lib/medkit/pills';

const run = (actions: TrayAction[], splittable = true): TrayState => actions.reduce((s, a) => trayReduce(s, a, splittable).state, EMPTY_TRAY);

describe('halvesText', () => {
  it('words', () => {
    expect(halvesText(0)).toBe('0 tablets');
    expect(halvesText(1)).toBe('½ tablet');
    expect(halvesText(2)).toBe('1 tablet');
    expect(halvesText(3)).toBe('1½ tablets');
    expect(halvesText(4)).toBe('2 tablets');
  });
});

describe('dose arithmetic', () => {
  it('tablets and halves', () => {
    expect(tabletsFor(37.5, 25)).toBe(1.5);
    expect(halvesFor(37.5, 25)).toBe(3);
    expect(halvesFor(12.5, 25)).toBe(1);
    expect(halvesFor(50, 25)).toBe(4);
    expect(halvesFor(30, 25)).toBeNull();
    expect(halvesFor(0.3, 0.1)).toBe(6);
    expect(halvesFor(1, 0)).toBeNull();
    expect(halvesFor(-5, 5)).toBeNull();
  });
});

describe('tray reducer', () => {
  it('adds wholes and halves in order and removes the last', () => {
    const s = run([{ type: 'addWhole' }, { type: 'split' }, { type: 'addHalf' }]);
    expect(s).toEqual({ cup: ['whole', 'half'], spare: 1 });
    expect(cupHalves(s)).toBe(3);
    expect(run([{ type: 'addWhole' }, { type: 'split' }, { type: 'addHalf' }, { type: 'removeLast' }]).cup).toEqual(['whole']);
  });
  it('refuses to split an unsplittable tablet', () => {
    const r = trayReduce(EMPTY_TRAY, { type: 'split' }, false);
    expect(r.refused).toBe(true);
    expect(r.state).toBe(EMPTY_TRAY);
  });
  it('addHalf and removeLast do nothing when there is nothing to move', () => {
    expect(trayReduce(EMPTY_TRAY, { type: 'addHalf' }, true).state).toBe(EMPTY_TRAY);
    expect(trayReduce(EMPTY_TRAY, { type: 'removeLast' }, true).state).toBe(EMPTY_TRAY);
  });
  it('caps the cup at six tablets and clears', () => {
    const s = run(Array.from({ length: 9 }, () => ({ type: 'addWhole' }) as TrayAction));
    expect(cupHalves(s)).toBe(CUP_CAP_TABLETS * 2);
    expect(run([{ type: 'addWhole' }, { type: 'split' }, { type: 'clear' }])).toEqual(EMPTY_TRAY);
  });
  it('builds a tray from halves', () => {
    expect(trayFromHalves(3)).toEqual({ cup: ['whole', 'half'], spare: 0 });
    expect(cupHalves(trayFromHalves(99))).toBe(12);
  });
});
