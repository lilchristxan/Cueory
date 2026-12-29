import { describe, expect, it } from 'vitest';
import {
  detectDelimiter,
  guardFormula,
  readCsv,
  unguardFormula,
  writeCsv,
  writeCsvCell,
} from '../../src/study-set/csv-core';

// Golden cases for the one shared CSV reader and writer (docs/proposals/one-study-app.md, section 3.4).
// All text here is made up for the test; nothing comes from real questions.

const BOM = '\uFEFF';

describe('study-set csv core: reading', () => {
  it('drops a leading byte order mark, and only a leading one', () => {
    expect(readCsv(`${BOM}a,b\r\nc,d`)).toEqual([['a', 'b'], ['c', 'd']]);
    expect(readCsv(`a,${BOM}b`)).toEqual([['a', `${BOM}b`]]);
  });

  it('reads CRLF, LF and CR line ends the same way', () => {
    const expected = [['a', 'b'], ['c', 'd']];
    expect(readCsv('a,b\r\nc,d')).toEqual(expected);
    expect(readCsv('a,b\nc,d')).toEqual(expected);
    expect(readCsv('a,b\rc,d')).toEqual(expected);
  });

  it('keeps line breaks inside quoted cells', () => {
    expect(readCsv('"line\nbreak","crlf\r\nbreak",x')).toEqual([['line\nbreak', 'crlf\r\nbreak', 'x']]);
  });

  it('reads doubled quotes inside quoted cells as one quote', () => {
    expect(readCsv('"say ""hi""","a""b"')).toEqual([['say "hi"', 'a"b']]);
    expect(readCsv('"one, two"," padded "')).toEqual([['one, two', ' padded ']]);
  });

  it('does not add an empty row for an empty last line', () => {
    expect(readCsv('a,b\r\n')).toEqual([['a', 'b']]);
    expect(readCsv('a,b\n')).toEqual([['a', 'b']]);
    expect(readCsv('a,b\r\nc,d\r\n')).toEqual([['a', 'b'], ['c', 'd']]);
    expect(readCsv('')).toEqual([]);
  });

  it('keeps a blank line in the middle as a row with one empty cell', () => {
    expect(readCsv('a,b\n\nc,d')).toEqual([['a', 'b'], [''], ['c', 'd']]);
  });

  it('keeps empty cells, including a trailing delimiter', () => {
    expect(readCsv('a,,c')).toEqual([['a', '', 'c']]);
    expect(readCsv('a,')).toEqual([['a', '']]);
    expect(readCsv(',')).toEqual([['', '']]);
  });

  it('reads a semicolon file when the delimiter is given or detected', () => {
    expect(readCsv('a;b\r\n"c;d";e', { delimiter: ';' })).toEqual([['a', 'b'], ['c;d', 'e']]);
    expect(readCsv('a;b\r\n"c;d";e')).toEqual([['a', 'b'], ['c;d', 'e']]);
  });

  it('reads a tab-separated file when the delimiter is given or detected', () => {
    expect(readCsv('a\tb\r\nc\t"d\te"', { delimiter: '\t' })).toEqual([['a', 'b'], ['c', 'd\te']]);
    expect(readCsv('a\tb\r\nc\td')).toEqual([['a', 'b'], ['c', 'd']]);
  });
});

describe('study-set csv core: delimiter detection', () => {
  it('looks only at the header line of a file with CR line ends', () => {
    expect(readCsv('kind;front;back\rterm;one;two, three')).toEqual([['kind', 'front', 'back'], ['term', 'one', 'two, three']]);
    expect(readCsv('kind\tfront\rterm\tone, two')).toEqual([['kind', 'front'], ['term', 'one, two']]);
  });

  it('picks comma, semicolon or tab from the header line', () => {
    expect(detectDelimiter('kind,id,front\r\nterm,t1,a;b')).toBe(',');
    expect(detectDelimiter('kind;id;front\r\nterm;t1;a,b')).toBe(';');
    expect(detectDelimiter('kind\tid\tfront\r\nterm\tt1\ta,b')).toBe('\t');
  });

  it('looks past a byte order mark and uses comma when nothing else fits', () => {
    expect(detectDelimiter(`${BOM}kind;id`)).toBe(';');
    expect(detectDelimiter('kind')).toBe(',');
    expect(detectDelimiter('')).toBe(',');
    expect(detectDelimiter('a\tb,c')).toBe(',');
  });
});

describe('study-set csv core: writing', () => {
  it('writes commas and CRLF line ends, with no final line break by default', () => {
    expect(writeCsv([['a', 'b'], ['c', 'd']])).toBe('a,b\r\nc,d');
    expect(writeCsv([['a', 'b'], ['c', 'd']], { finalLineBreak: true })).toBe('a,b\r\nc,d\r\n');
    expect(writeCsv([], { finalLineBreak: true })).toBe('');
  });

  it('quotes only the cells that need it and doubles quotes (RFC 4180)', () => {
    expect(writeCsvCell('plain')).toBe('plain');
    expect(writeCsvCell('a,b')).toBe('"a,b"');
    expect(writeCsvCell('say "hi"')).toBe('"say ""hi"""');
    expect(writeCsvCell('two\nlines')).toBe('"two\nlines"');
    expect(writeCsvCell(' padded')).toBe('" padded"');
    expect(writeCsvCell('padded ')).toBe('"padded "');
  });

  it('round-trips awkward cells', () => {
    const rows = [
      ['kind', 'front', 'back'],
      ['term', 'Comma, here', 'He said "plan ahead"'],
      ['term', ' leading space', 'trailing space '],
      ['term', 'two\nlines', 'crlf\r\nlines'],
      ['term', 'Ünïcode ✓', ''],
    ];
    expect(readCsv(writeCsv(rows, { formulaGuard: false }))).toEqual(rows);
  });
});

describe('study-set csv core: spreadsheet formula guard', () => {
  it('puts an apostrophe before a cell starting with =, +, - or @', () => {
    expect(guardFormula('=1+1')).toBe("'=1+1");
    expect(guardFormula('+cmd')).toBe("'+cmd");
    expect(guardFormula('-x')).toBe("'-x");
    expect(guardFormula('@name')).toBe("'@name");
    expect(guardFormula('plain')).toBe('plain');
    expect(guardFormula('a=b')).toBe('a=b');
  });

  it('guards every cell on export, after quoting when needed', () => {
    expect(writeCsv([['front', 'back'], ['=1+1', '+cmd'], ['-x', '@name']])).toBe(
      "front,back\r\n'=1+1,'+cmd\r\n'-x,'@name",
    );
    expect(writeCsv([['=a,b']])).toBe('"\'=a,b"');
  });

  it('leaves the guard off when asked', () => {
    expect(writeCsv([['=1+1', 'b']], { formulaGuard: false })).toBe('=1+1,b');
  });

  it('takes the guard apostrophe off again, and leaves other apostrophes alone', () => {
    expect(unguardFormula("'=1+1")).toBe('=1+1');
    expect(unguardFormula("'+cmd")).toBe('+cmd');
    expect(unguardFormula("'-x")).toBe('-x');
    expect(unguardFormula("'@name")).toBe('@name');
    expect(unguardFormula("'plain")).toBe("'plain");
    expect(unguardFormula("'")).toBe("'");
  });

  it('round-trips guarded cells through write, read and unguard', () => {
    const rows = [['=1+1', '+cmd', '-x', '@name'], ['plain', "'quoted"]];
    const back = readCsv(writeCsv(rows)).map((row) => row.map(unguardFormula));
    expect(back).toEqual(rows);
  });
});

describe('a delimiter inside quotes in the header', () => {
  it('does not decide what the file is separated with', () => {
    expect(detectDelimiter('Front;Back;"Notes, sources"\r\n')).toBe(';');
    expect(detectDelimiter('"one, two"\tthree')).toBe('\t');
    expect(detectDelimiter('"one; two",three')).toBe(',');
  });
});
