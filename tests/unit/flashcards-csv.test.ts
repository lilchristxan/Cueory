import { describe, expect, it } from 'vitest';
import { cardsToCsv, csvCell, csvToCards, parseCsv, serializeCsv } from '../../src/islands/flashcards/csv';

describe('flashcards csv', () => {
  it('parses plain rows, CRLF and a missing final line break', () => {
    expect(parseCsv('a,b\r\nc,d')).toEqual([['a', 'b'], ['c', 'd']]);
    expect(parseCsv('a,b\n')).toEqual([['a', 'b']]);
  });

  it('keeps commas, doubled quotes and line breaks inside quoted cells', () => {
    expect(parseCsv('"one, two","say ""hi""","line\nbreak"')).toEqual([['one, two', 'say "hi"', 'line\nbreak']]);
  });

  it('keeps empty cells and drops a leading byte order mark', () => {
    expect(parseCsv('﻿a,,c')).toEqual([['a', '', 'c']]);
  });

  it('quotes only the cells that need it', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell(' padded')).toBe('" padded"');
    expect(serializeCsv([['a', 'b,c']])).toBe('a,"b,c"');
  });

  it('writes a front,back header row then one row per card', () => {
    expect(cardsToCsv([{ front: 'Term', back: 'Definition' }])).toBe('front,back\r\nTerm,Definition');
  });

  it('round-trips awkward text', () => {
    const cards = [
      { front: 'Comma, here', back: 'He said "plan ahead"' },
      { front: ' leading space', back: 'trailing space ' },
      { front: 'Ünïcode ✓', back: '' },
    ];
    expect(csvToCards(cardsToCsv(cards)).cards).toEqual(cards.map((c) => ({ front: c.front.trim(), back: c.back.trim() })));
  });

  it('skips the header row in any case, and rows with nothing in them', () => {
    const result = csvToCards('Front,BACK\nTerm,Definition\n,\n\nOther,Thing');
    expect(result.hadHeader).toBe(true);
    expect(result.cards).toEqual([{ front: 'Term', back: 'Definition' }, { front: 'Other', back: 'Thing' }]);
  });

  it('treats a first row that is not the header as a card', () => {
    const result = csvToCards('Term,Definition');
    expect(result.hadHeader).toBe(false);
    expect(result.cards).toEqual([{ front: 'Term', back: 'Definition' }]);
  });

  it('turns a line break inside a cell into one line, and reads tab-separated text', () => {
    expect(csvToCards('"two\nlines",back').cards).toEqual([{ front: 'two lines', back: 'back' }]);
    expect(csvToCards('a\tb\nc\td').cards).toEqual([{ front: 'a', back: 'b' }, { front: 'c', back: 'd' }]);
  });

  it('gives an empty back to a row with one cell', () => {
    expect(csvToCards('only').cards).toEqual([{ front: 'only', back: '' }]);
    expect(csvToCards('').cards).toEqual([]);
  });
});
