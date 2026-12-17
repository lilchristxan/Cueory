import { describe, expect, it } from 'vitest';
import { CALC_START, calcDisplay, calcEval, calcKey, keyboardToCalc, type CalcState } from '../../src/lib/math-board/calculator';

const press = (keys: string[], from: CalcState = CALC_START) => keys.reduce(calcKey, from);

describe('calculator', () => {
  it('evaluates brackets, percent, unary minus and decimals', () => {
    expect(calcEval('(2+3)×4')).toBe(20);
    expect(calcEval('50%')).toBe(0.5);
    expect(calcEval('−5+2')).toBe(-3);
    expect(calcEval('176÷2.2')).toBeCloseTo(80, 9);
  });
  it('rejects anything that is not a sum', () => {
    expect(() => calcEval('5××2')).toThrow();
    expect(() => calcEval('abc')).toThrow();
    expect(() => calcEval('')).toThrow();
  });
  it('shows the sum and the answer', () => {
    const s = press([...'500', '×', '5', '÷', ...'250', '=']);
    expect(calcDisplay(s)).toEqual({ top: '500 × 5 ÷ 250 =', main: '10' });
  });
  it('says to check the entry for a bad sum', () => {
    const s = press(['5', '×', '×', '2', '=']);
    expect(calcDisplay(s).top).toBe('check the entry');
    expect(s.err).toBe(true);
  });
  it('a digit after a result starts a new sum; an operator carries the result on', () => {
    const done = press(['2', '+', '3', '=']);
    expect(calcKey(done, '7').expr).toBe('7');
    expect(calcKey(done, '×').expr).toBe('5×');
  });
  it('clear and backspace', () => {
    expect(press(['1', '2', '<']).expr).toBe('1');
    expect(press(['1', 'C'])).toEqual(CALC_START);
    expect(calcDisplay(CALC_START).main).toBe('0');
  });
  it('stops growing at 26 characters', () => {
    expect(press(Array.from({ length: 40 }, () => '1')).expr).toHaveLength(27);
  });
  it('maps physical keys', () => {
    expect(keyboardToCalc('7')).toBe('7');
    expect(keyboardToCalc('*')).toBe('×');
    expect(keyboardToCalc('/')).toBe('÷');
    expect(keyboardToCalc('-')).toBe('−');
    expect(keyboardToCalc('Enter')).toBe('=');
    expect(keyboardToCalc('Backspace')).toBe('<');
    expect(keyboardToCalc('q')).toBeNull();
  });
});
