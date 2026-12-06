import { describe, expect, it } from 'vitest';
import {
  CHOICES_START, actionFromKey, applyAction, giveUpChoice, pickChoice, resetChoices, startChoices, strikeChoice, submitChoice, typingTarget, verdict,
} from '../../src/lib/math-board/choices';

describe('choices', () => {
  it('starts with the sample cross-outs', () => {
    expect(startChoices([3]).struck).toEqual([3]);
    expect(verdict(startChoices([3]), 2)).toBe('idle');
  });
  it('crossing out toggles, and picking clears a cross-out', () => {
    let s = strikeChoice(CHOICES_START, 0);
    expect(s.struck).toContain(0);
    s = strikeChoice(s, 0);
    expect(s.struck).not.toContain(0);
    s = strikeChoice(startChoices([3]), 3);
    s = strikeChoice(s, 3);
    s = pickChoice(strikeChoice(s, 3), 3);
    expect(s.struck).not.toContain(3);
    expect(s.pick).toBe(3);
  });
  it('wrong, then right', () => {
    let s = submitChoice(pickChoice(CHOICES_START, 0));
    expect(verdict(s, 2)).toBe('wrong');
    s = submitChoice(pickChoice(resetChoices(s), 2));
    expect(verdict(s, 2)).toBe('right');
  });
  it('submitting nothing stays idle', () => {
    expect(verdict(submitChoice(CHOICES_START), 2)).not.toBe('right');
  });
  it("don't know locks the question with no pick, and it is a miss", () => {
    const s = giveUpChoice(pickChoice(CHOICES_START, 1));
    expect(s.submitted).toBe(true);
    expect(s.pick).toBe(-1);
    expect(verdict(s, 2)).toBe('wrong');
    expect(pickChoice(s, 2)).toBe(s);
  });
  it('keys 1 to 4 pick, Shift 1 to 4 cross out (by code, so Shift+1 is not "!"), Enter submits', () => {
    expect(actionFromKey({ key: '2', code: 'Digit2' }, 4)).toEqual({ kind: 'pick', index: 1 });
    expect(actionFromKey({ key: '@', code: 'Digit2', shiftKey: true }, 4)).toEqual({ kind: 'strike', index: 1 });
    expect(actionFromKey({ key: '4', code: 'Numpad4' }, 4)).toEqual({ kind: 'pick', index: 3 });
    expect(actionFromKey({ key: 'Enter' }, 4)).toEqual({ kind: 'submit' });
    expect(actionFromKey({ key: '5', code: 'Digit5' }, 4)).toBeNull();
    expect(actionFromKey({ key: '1', code: 'Digit1', ctrlKey: true }, 4)).toBeNull();
    expect(actionFromKey({ key: 'a' }, 4)).toBeNull();
  });
  it('applies actions', () => {
    const s = applyAction(applyAction(CHOICES_START, { kind: 'pick', index: 1 }), { kind: 'submit' });
    expect(s.pick).toBe(1);
    expect(s.submitted).toBe(true);
  });
  it('leaves keys alone inside fields', () => {
    expect(typingTarget({ tagName: 'input' })).toBe(true);
    expect(typingTarget({ tagName: 'SELECT' })).toBe(true);
    expect(typingTarget({ tagName: 'div', isContentEditable: true })).toBe(true);
    expect(typingTarget({ tagName: 'BUTTON' })).toBe(false);
    expect(typingTarget(null)).toBe(false);
  });
});
