import { describe, expect, it } from 'vitest';
import { CSV_HEADER, fromCsv, readCsv, toCsv } from '../../src/islands/fillin/csv';
import { parseLine, serializeLine } from '../../src/islands/fillin/model';

const lines = (...raw: string[]) => raw.map((text, i) => parseLine(text, `l${i}`));

describe('fill-in CSV', () => {
  it('writes a header row that explains the blank format, then one line per row', () => {
    const csv = toCsv(lines('[[Whisk]] the eggs', 'Plain line'));
    const rows = csv.trim().split('\r\n');
    expect(rows[0]).toBe(CSV_HEADER);
    expect(CSV_HEADER).toContain('[[word]]');
    expect(rows[1]).toBe('[[Whisk]] the eggs');
    expect(rows[2]).toBe('Plain line');
  });

  it('quotes cells that hold commas or quotes, and doubles the quotes', () => {
    const csv = toCsv(lines('Add the [[salt]], then "stir"'));
    expect(csv.split('\r\n')[1]).toBe('"Add the [[salt]], then ""stir"""');
  });

  it('round-trips lines with commas, quotes and accepted answers', () => {
    const original = lines('[[Whisk]] the eggs, then [[stir|mix]]', 'She said "hello", then left', '[[a]],[[b]]', 'Plain');
    const back = fromCsv(toCsv(original));
    expect(back.map(serializeLine)).toEqual(original.map(serializeLine));
  });

  it('reads quoted cells with line breaks inside as one line', () => {
    expect(readCsv('a,"b\nc",d\r\ne').map((row) => row.length)).toEqual([3, 1]);
    expect(fromCsv('"first\nsecond [[x]]"').map(serializeLine)).toEqual(['first second [[x]]']);
  });

  it('reads a file with no header, a byte order mark, blank rows and extra columns', () => {
    const rows = fromCsv('﻿[[One]] two\r\n\r\nThree [[four]],ignored,cells\r\n');
    expect(rows.map(serializeLine)).toEqual(['[[One]] two', 'Three [[four]]']);
  });

  it('skips only the exact header row', () => {
    expect(fromCsv(`${CSV_HEADER}\nA [[b]]`).map(serializeLine)).toEqual(['A [[b]]']);
    expect(fromCsv('Line\nA [[b]]').map(serializeLine)).toEqual(['Line', 'A [[b]]']);
  });

  it('gives an empty file no lines', () => {
    expect(fromCsv('')).toEqual([]);
    expect(fromCsv(CSV_HEADER)).toEqual([]);
  });
});

describe('fill-in CSV spacing', () => {
  it('trims the spaces around an imported line', () => {
    expect(fromCsv('"  padded [[x]]  "').map(serializeLine)).toEqual(['padded [[x]]']);
  });
});
