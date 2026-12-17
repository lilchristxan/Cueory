import { describe, expect, it } from 'vitest';
import {
  addAlt, blankSpans, blanksOf, bankRowsFor, BANK_ROWS_PER_PAGE, splitBank, checkAnswer, flatText, markRange, markableRange, paginate, parseLine, practiceLines, removeAlt,
  serializeLine, snapRange, unmarkBlank, unmarkRange, wordBank,
} from '../../src/islands/fillin/model';

const line = (raw: string) => parseLine(raw, 'x');
const words = (l: ReturnType<typeof line>) => blanksOf(l).map((b) => b.word);

describe('fill-in line format', () => {
  it('reads blanks between double brackets and writes them back unchanged', () => {
    const l = line('[[Whisk]] the eggs until they are [[frothy|foamy]].');
    expect(l.segs).toEqual([
      { kind: 'blank', word: 'Whisk', alts: [] },
      { kind: 'text', text: ' the eggs until they are ' },
      { kind: 'blank', word: 'frothy', alts: ['foamy'] },
      { kind: 'text', text: '.' },
    ]);
    expect(serializeLine(l)).toBe('[[Whisk]] the eggs until they are [[frothy|foamy]].');
    expect(flatText(l)).toBe('Whisk the eggs until they are frothy.');
  });

  it('keeps empty or unclosed brackets as plain text', () => {
    expect(flatText(line('Open [[ ]] close'))).toBe('Open [[ ]] close');
    expect(blanksOf(line('Open [[ ]] close'))).toHaveLength(0);
    expect(blanksOf(line('No close [[word'))).toHaveLength(0);
  });

  it('turns line breaks and tabs into spaces, because a line is one row', () => {
    expect(flatText(line('one\ntwo\tthree'))).toBe('one two three');
  });

  it('drops repeated alternatives and one equal to the word', () => {
    expect(blanksOf(line('[[a|a|b|b]]'))[0]!.alts).toEqual(['b']);
  });
});

describe('snapping a selection to words', () => {
  const text = 'Stir the soup with a wooden spoon.';
  it('grows a partial word to the whole word', () => {
    expect(snapRange(text, 24, 27)).toEqual([21, 27]);
  });
  it('drops spaces and punctuation at the ends', () => {
    expect(snapRange(text, 20, 34)).toEqual([21, 33]);
    expect(snapRange(text, 4, 4)).toBeNull();
    expect(snapRange(text, 4, 5)).toBeNull();
  });
  it('treats an apostrophe inside a word as part of it', () => {
    expect(snapRange("it's cold", 0, 2)).toEqual([0, 4]);
  });
});

describe('marking blanks', () => {
  it('marks a selected word and leaves the rest as text', () => {
    const l = markRange(line('Stir the soup with a wooden spoon.'), 21, 27);
    expect(serializeLine(l)).toBe('Stir the soup with a [[wooden]] spoon.');
  });

  it('marks a phrase as one blank', () => {
    const l = markRange(line('Let the bread cool before you slice it.'), 8, 18);
    expect(serializeLine(l)).toBe('Let the [[bread cool]] before you slice it.');
  });

  it('marks a word at the very start and the very end', () => {
    expect(serializeLine(markRange(line('Whisk the eggs'), 0, 5))).toBe('[[Whisk]] the eggs');
    expect(serializeLine(markRange(line('Whisk the eggs'), 10, 14))).toBe('Whisk the [[eggs]]');
  });

  it('does nothing for an empty or space-only selection', () => {
    const l = line('Whisk the eggs');
    expect(markRange(l, 5, 6)).toBe(l);
    expect(markRange(l, 3, 3)).toBe(l);
  });

  it('marking exactly an existing blank changes nothing and keeps its accepted answers', () => {
    const l = line('Pour into a [[warm|hot]] pan.');
    expect(markRange(l, 12, 16)).toBe(l);
  });

  it('merges a blank the selection only partly covers into one wider blank', () => {
    const l = line('Let the [[bread]] cool before you slice it.');
    // flat: "Let the bread cool before you slice it." ; select "ad cool"
    const merged = markRange(l, 11, 18);
    expect(serializeLine(merged)).toBe('Let the [[bread cool]] before you slice it.');
  });

  it('merges two blanks and the text between them', () => {
    const l = line('[[Whisk]] the [[eggs]] now');
    const merged = markRange(l, 0, 14);
    expect(serializeLine(merged)).toBe('[[Whisk the eggs]] now');
  });

  it('drops the accepted answers of a blank it merges away', () => {
    const merged = markRange(line('[[a|b]] c'), 0, 3);
    expect(serializeLine(merged)).toBe('[[a c]]');
  });

  it('keeps blanks outside the selection', () => {
    const l = markRange(line("[[Pour]] the batter into a warm pan."), 23, 27);
    expect(serializeLine(l)).toBe('[[Pour]] the batter into a [[warm]] pan.');
    expect(words(l)).toEqual(['Pour', 'warm']);
  });

  it('refuses a selection that holds the bar or bracket characters', () => {
    const l = line('a | b');
    expect(markableRange(l, 0, 5)).toBeNull();
    expect(markRange(l, 0, 5)).toBe(l);
  });

  it('reports the span of each blank in the flat text', () => {
    expect(blankSpans(line('[[Whisk]] the [[eggs]]'))).toEqual([
      { index: 0, start: 0, end: 5 },
      { index: 2, start: 10, end: 14 },
    ]);
  });
});

describe('unmarking blanks', () => {
  it('turns one blank back into text and joins the neighbours', () => {
    const l = unmarkBlank(line('Let the [[bread]] cool'), 1);
    expect(l.segs).toEqual([{ kind: 'text', text: 'Let the bread cool' }]);
  });
  it('ignores an index that is not a blank', () => {
    const l = line('Let the [[bread]] cool');
    expect(unmarkBlank(l, 0)).toBe(l);
    expect(unmarkBlank(l, 9)).toBe(l);
  });
  it('unmarks every blank a selection touches', () => {
    const l = line('[[Whisk]] the [[eggs]] and [[milk]]');
    const out = unmarkRange(l, 3, 12);
    expect(serializeLine(out)).toBe('Whisk the eggs and [[milk]]');
  });
  it('leaves a line alone when the selection touches no blank', () => {
    const l = line('[[Whisk]] the eggs');
    expect(unmarkRange(l, 7, 10)).toBe(l);
  });
  it('marking then unmarking returns the original text', () => {
    const original = line('Stir the soup with a wooden spoon.');
    const marked = markRange(original, 21, 27);
    expect(unmarkRange(marked, 21, 27).segs).toEqual(original.segs);
  });
});

describe('accepted answers', () => {
  it('adds, repeats and removes', () => {
    let l = line('Whisk until [[frothy]].');
    l = addAlt(l, 1, ' foamy ');
    expect(blanksOf(l)[0]!.alts).toEqual(['foamy']);
    expect(addAlt(l, 1, 'foamy')).toBe(l);
    expect(addAlt(l, 1, 'frothy')).toBe(l);
    expect(addAlt(l, 1, '   ')).toBe(l);
    expect(addAlt(l, 0, 'x')).toBe(l);
    expect(blanksOf(addAlt(l, 1, 'a|b'))[0]!.alts).toEqual(['foamy', 'a b']);
    expect(blanksOf(removeAlt(l, 1, 'foamy'))[0]!.alts).toEqual([]);
  });
});

describe('checking an answer', () => {
  const blank = blanksOf(line('[[Whisk|Beat]]'))[0]!;
  it('accepts the word and each accepted answer', () => {
    expect(checkAnswer(blank, 'Whisk')).toBe(true);
    expect(checkAnswer(blank, 'Beat')).toBe(true);
  });
  it('is exact: other words, an empty answer, different case and extra spaces are not right', () => {
    expect(checkAnswer(blank, 'Stir')).toBe(false);
    expect(checkAnswer(blank, '')).toBe(false);
    expect(checkAnswer(blank, 'whisk')).toBe(false);
    expect(checkAnswer(blank, ' Whisk')).toBe(false);
  });
});

describe('practice lines and the word bank', () => {
  const lines = [line('[[Whisk]] the eggs'), line('A plain line'), line('Let the [[bread]] [[cool]]'), line('[[Whisk]] again')];
  it('practises only the lines that have a blank', () => {
    expect(practiceLines(lines).map((l) => flatText(l))).toEqual(['Whisk the eggs', 'Let the bread cool', 'Whisk again']);
  });
  it('lists each word once in lower case, alphabetically', () => {
    expect(wordBank(lines)).toEqual(['bread', 'cool', 'whisk']);
    expect(wordBank([line('nothing here')])).toEqual([]);
  });
  it('gives the bank no rows when it is empty', () => {
    expect(bankRowsFor([])).toBe(0);
    expect(bankRowsFor(['a'])).toBeGreaterThan(0);
  });
});

describe('print pagination', () => {
  it('keeps every line, in order, over as many pages as needed', () => {
    const many = Array.from({ length: 60 }, (_, i) => line(`Line ${i} with a [[word]] in it`));
    const pages = paginate(many, { bankRows: 2 });
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.flat().map((l) => l.id)).toEqual(many.map((l) => l.id));
    expect(pages.every((page) => page.length > 0)).toBe(true);
  });
  it('gives an empty set one empty page', () => {
    expect(paginate([], { bankRows: 0 })).toEqual([[]]);
  });
});

describe('long word banks', () => {
  const words = Array.from({ length: 300 }, (_, i) => `word${String(i).padStart(3, '0')}abcdefghij`);
  it('splits a long bank into groups that each fit one page, keeping every word in order', () => {
    const groups = splitBank(words);
    expect(groups.length).toBeGreaterThan(1);
    expect(groups.flat()).toEqual(words);
    expect(groups.every((group) => bankRowsFor(group) <= BANK_ROWS_PER_PAGE)).toBe(true);
  });
  it('keeps a short bank in one group and an empty bank in none', () => {
    expect(splitBank(['a', 'b'])).toEqual([['a', 'b']]);
    expect(splitBank([])).toEqual([]);
  });
  it('adds pages for bank groups left over and keeps every line', () => {
    const groups = splitBank(words);
    const few = [line('One [[word]] here')];
    const pages = paginate(few, { bankRows: groups.map((group) => bankRowsFor(group)) });
    expect(pages.length).toBe(groups.length);
    expect(pages.flat().map((l) => l.id)).toEqual(few.map((l) => l.id));
  });
  it('reserves each page its own bank rows', () => {
    const many = Array.from({ length: 30 }, (_, i) => line(`Line ${i} with a [[word]] in it`));
    const pages = paginate(many, { bankRows: [10, 10] });
    expect(pages.flat().map((l) => l.id)).toEqual(many.map((l) => l.id));
    expect(pages.slice(0, 2).map((page) => page.length)).toEqual([5, 8]);
  });
});

describe('splitEdited', () => {
  it('splits on newlines, keeps the first id and drops empty lines', async () => {
    const { splitEdited } = await import('../../src/islands/fillin/model');
    const made = splitEdited('one [[two]]\n\n  three ', 'keep', 500)!;
    expect(made.map((line) => line.id)[0]).toBe('keep');
    expect(made).toHaveLength(2);
  });
  it('rejects a line over the limit, and accepts the shortened text afterwards', async () => {
    const { splitEdited } = await import('../../src/islands/fillin/model');
    expect(splitEdited('a'.repeat(501), 'x', 500)).toBeNull();
    expect(splitEdited('[[' + 'a'.repeat(501) + ']]', 'x', 500)).toBeNull();
    expect(splitEdited('a'.repeat(500), 'x', 500)).toHaveLength(1);
  });
});
