import { describe, expect, it } from 'vitest';
import { siteWords, barcodeBars, digitalDigits, sevenSegments, format12, format24, hourAngle, minuteAngle, minutesBetween, parseTime, sameMinute, spoken } from '../../src/lib/medkit/time';

describe('medkit time', () => {
  it('parses and formats', () => {
    expect(parseTime('2100')).toEqual({ hour24: 21, minute: 0 });
    expect(parseTime('0005')).toEqual({ hour24: 0, minute: 5 });
    expect(parseTime('2400')).toBeNull();
    expect(parseTime('2160')).toBeNull();
    expect(parseTime('9:00')).toBeNull();
    for (const s of ['0000', '1200', '0005', '2359', '2100']) expect(format24(parseTime(s)!)).toBe(s);
  });
  it('formats 12-hour time', () => {
    expect(format12({ hour24: 0, minute: 0 })).toBe('12:00 AM');
    expect(format12({ hour24: 12, minute: 0 })).toBe('12:00 PM');
    expect(format12({ hour24: 0, minute: 5 })).toBe('12:05 AM');
    expect(format12({ hour24: 23, minute: 59 })).toBe('11:59 PM');
    expect(format12({ hour24: 21, minute: 0 })).toBe('9:00 PM');
  });
  it('gives hand angles', () => {
    expect(hourAngle({ hour24: 21, minute: 0 })).toBe(270);
    expect(minuteAngle({ hour24: 21, minute: 0 })).toBe(0);
    expect(hourAngle({ hour24: 0, minute: 0 })).toBe(0);
    expect(hourAngle({ hour24: 12, minute: 0 })).toBe(0);
    expect(hourAngle({ hour24: 15, minute: 40 })).toBeCloseTo(110, 5);
    expect(minuteAngle({ hour24: 15, minute: 40 })).toBe(240);
    expect(minuteAngle({ hour24: 23, minute: 59 })).toBe(354);
  });
  it('compares', () => {
    expect(sameMinute({ hour24: 9, minute: 0 }, { hour24: 9, minute: 0 })).toBe(true);
    expect(sameMinute({ hour24: 9, minute: 0 }, { hour24: 21, minute: 0 })).toBe(false);
    expect(minutesBetween({ hour24: 20, minute: 45 }, { hour24: 21, minute: 0 })).toBe(15);
    expect(minutesBetween({ hour24: 23, minute: 59 }, { hour24: 0, minute: 5 })).toBe(6);
    expect(minutesBetween({ hour24: 21, minute: 0 }, { hour24: 20, minute: 45 })).toBe(1425);
  });
  it('speaks', () => {
    expect(spoken({ hour24: 0, minute: 5 })).toBe('12:05 AM, 0005 hours');
  });
  it('makes a stable barcode', () => {
    const a = barcodeBars('00482913');
    expect(a).toEqual(barcodeBars('00482913'));
    expect(a).not.toEqual(barcodeBars('00482914'));
    expect(a.length).toBeGreaterThan(20);
    for (let i = 1; i < a.length; i += 1) expect(a[i]!.x).toBeGreaterThan(a[i - 1]!.x + a[i - 1]!.w - 1);
  });
  it('lights seven-segment digits', () => {
    expect(sevenSegments(8)).toHaveLength(7);
    expect(sevenSegments(1)).toEqual(['b', 'c']);
    expect(digitalDigits({ hour24: 21, minute: 5 })).toEqual([null, 9, 0, 5]);
    expect(digitalDigits({ hour24: 0, minute: 5 })).toEqual([1, 2, 0, 5]);
    expect(digitalDigits({ hour24: 12, minute: 0 })).toEqual([1, 2, 0, 0]);
  });
  it('turns a site id into plain words', () => {
    expect(siteWords('deltoid-left')).toBe('Left deltoid');
    expect(siteWords('upper-arm-back-right')).toBe('Right upper arm back');
    expect(siteWords('vastus-lateralis-left')).toBe('Left vastus lateralis');
  });
});
