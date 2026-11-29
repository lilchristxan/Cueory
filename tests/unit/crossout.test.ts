import { describe, expect, it } from 'vitest';
import {
  NO_CROSS_OUTS, choiceKey, clearCrossOut, crossShortcut, isTypingTarget, keepCrossOuts, pickShortcut, toggleCrossOut,
} from '../../src/islands/crossout';

describe('cross-out set', () => {
  it('toggles an option out and back without changing the original set', () => {
    const one = toggleCrossOut(NO_CROSS_OUTS, 'a');
    expect([...one]).toEqual(['a']);
    expect(NO_CROSS_OUTS.size).toBe(0);
    expect(toggleCrossOut(one, 'a').size).toBe(0);
  });
  it('picking an option clears only its own cross-out', () => {
    const both = toggleCrossOut(toggleCrossOut(NO_CROSS_OUTS, 'a'), 'b');
    expect([...clearCrossOut(both, 'a')]).toEqual(['b']);
    expect(clearCrossOut(both, 'z')).toBe(both);
  });
  it('drops ids that are not options of the new question', () => {
    const crossed = toggleCrossOut(toggleCrossOut(NO_CROSS_OUTS, 'a'), 'x');
    expect([...keepCrossOuts(crossed, ['a', 'b'])]).toEqual(['a']);
    expect(keepCrossOuts(crossed, ['a', 'x'])).toBe(crossed);
  });
});

describe('choiceKey', () => {
  it('maps 1 to 9 to picking and Shift+1 to 9 to crossing out', () => {
    expect(choiceKey({ code: 'Digit1', key: '1' }, 4)).toEqual({ kind: 'pick', index: 0 });
    expect(choiceKey({ code: 'Digit4', key: '4' }, 4)).toEqual({ kind: 'pick', index: 3 });
    expect(choiceKey({ code: 'Digit2', key: '@', shiftKey: true }, 4)).toEqual({ kind: 'cross', index: 1 });
    expect(choiceKey({ code: 'Numpad3', key: '3' }, 4)).toEqual({ kind: 'pick', index: 2 });
  });
  it('falls back to key when there is no code, but never for a shifted symbol', () => {
    expect(choiceKey({ key: '2' }, 4)).toEqual({ kind: 'pick', index: 1 });
    expect(choiceKey({ key: '@', shiftKey: true }, 4)).toBeNull();
  });
  it('ignores numbers past the last option, zero, letters and browser shortcuts', () => {
    expect(choiceKey({ code: 'Digit5', key: '5' }, 4)).toBeNull();
    expect(choiceKey({ code: 'Digit0', key: '0' }, 4)).toBeNull();
    expect(choiceKey({ code: 'KeyA', key: 'a' }, 4)).toBeNull();
    expect(choiceKey({ code: 'Digit1', key: '1', ctrlKey: true }, 4)).toBeNull();
    expect(choiceKey({ code: 'Digit1', key: '1', metaKey: true }, 4)).toBeNull();
    expect(choiceKey({ code: 'Digit1', key: '1', altKey: true }, 4)).toBeNull();
  });
});

describe('shortcut labels and typing targets', () => {
  it('names the shortcuts for the first nine options only', () => {
    expect(crossShortcut(0)).toBe('Shift+1');
    expect(crossShortcut(8)).toBe('Shift+9');
    expect(crossShortcut(9)).toBeUndefined();
    expect(pickShortcut(2)).toBe('3');
    expect(pickShortcut(-1)).toBeUndefined();
  });
  it('keeps digits for text fields but not for radios, checkboxes or buttons', () => {
    expect(isTypingTarget({ tagName: 'INPUT', type: 'text' })).toBe(true);
    expect(isTypingTarget({ tagName: 'input' })).toBe(true);
    expect(isTypingTarget({ tagName: 'TEXTAREA' })).toBe(true);
    expect(isTypingTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true);
    expect(isTypingTarget({ tagName: 'INPUT', type: 'radio' })).toBe(false);
    expect(isTypingTarget({ tagName: 'BUTTON' })).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});
