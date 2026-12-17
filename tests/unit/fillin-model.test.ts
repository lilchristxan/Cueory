import { describe, expect, it } from 'vitest';
import {
  addAlt, appendImport, applyEdit, blankSpans, blurKeepsEditorOpen, hasUnsavedWork, rowsFor, blanksOf, bankRowsFor, BANK_ROWS_PER_PAGE, NAME_DATE_ROWS, splitBank, checkAnswer, flatText, markRange, markableRange, paginate, parseLine, practiceLines, removeAlt,
  serializeLine, snapRange, unmarkBlank, unmarkRange, wordBank, type Line,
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

  // The print model: 18 rows a page, 3 of them the first page's header, plus the bank (and name and date) rows each page reserves.
  const budgetCheck = (pages: Line[][], bankRows: readonly number[], answers = false) =>
    pages.forEach((page, i) => {
      const start = (i === 0 ? 3 : 0) + (bankRows[i] ?? 0);
      const used = start + page.reduce((sum, l) => sum + rowsFor(l, 0, answers), 0);
      // Only a line taller than a whole page may overflow, and then it is alone on a page with no bank.
      if (used > 18) expect({ page: i, lines: page.length, bank: bankRows[i] ?? 0, alone: start + rowsFor(page[0]!, 0, answers) > 18 }).toEqual({ page: i, lines: 1, bank: 0, alone: true });
    });
  const tall = (words: number, id: string) => parseLine(`${'abcd '.repeat(words)}[[x]]`, id);
  const bankFor = (count: number, nameDate: boolean) => {
    const groups = splitBank(Array.from({ length: count }, (_, i) => `term${i}`));
    return (groups.length ? groups : [[]]).map((group, i) => bankRowsFor(group) + (i === 0 && nameDate ? NAME_DATE_ROWS : 0));
  };
  it('moves a tall first line off a full bank page instead of cutting it off', () => {
    const first = tall(40, 'first');
    expect(rowsFor(first)).toBeGreaterThanOrEqual(4);
    const bankRows = [13, 7];
    const pages = paginate([first, line('Then a [[word]]')], { bankRows });
    expect(pages[0]).toEqual([]);
    expect(pages[1]!.map((l) => l.id)[0]).toBe('first');
    budgetCheck(pages, bankRows);
    // The same with a real bank of about 90 words and the name and date lines.
    const real = bankFor(90, true);
    expect(real[0]! + 3).toBeGreaterThan(18 - rowsFor(first));
    const realPages = paginate([first], { bankRows: real });
    expect(realPages.flat().map((l) => l.id)).toEqual(['first']);
    budgetCheck(realPages, real);
  });
  it('keeps every page within its rows for any bank size and line height', () => {
    const giant = parseLine(`[[${'a'.repeat(1100)}]]`, 'giant');
    expect(rowsFor(giant, 0, true)).toBeGreaterThan(18);
    for (const count of [0, 5, 20, 45, 90, 150, 300]) {
      for (const nameDate of [false, true]) {
        const bankRows = bankFor(count, nameDate);
        for (const words of [1, 10, 25, 50, 99]) {
          const lines = Array.from({ length: 12 }, (_, i) => tall(i % 3 === 0 ? words : 2, `${count}-${words}-${i}`));
          const pages = paginate(lines, { bankRows });
          expect(pages.flat().map((l) => l.id)).toEqual(lines.map((l) => l.id));
          expect(pages.length).toBeGreaterThanOrEqual(bankRows.filter((rows) => rows > 0).length);
          // Every page holds a line or bank rows: no empty pages.
          pages.forEach((page, i) => expect(page.length > 0 || (bankRows[i] ?? 0) > 0).toBe(true));
          budgetCheck(pages, bankRows);
        }
        const withGiant = [line('A [[word]]'), giant, line('After [[it]]')];
        const keyPages = paginate(withGiant, { bankRows, answers: true });
        expect(keyPages.flat().map((l) => l.id)).toEqual(withGiant.map((l) => l.id));
        expect(keyPages.find((page) => page.some((l) => l.id === 'giant'))!.length).toBe(1);
        budgetCheck(keyPages, bankRows, true);
      }
    }
  });
});

describe('importing lines', () => {
  const limits = { maxLines: 300, maxLine: 500 };
  const many = (n: number, prefix: string) => Array.from({ length: n }, (_, i) => parseLine(`${prefix} ${i + 1}`, `${prefix}${i}`));
  it('adds every imported line after the lines with text, dropping empty lines', () => {
    const result = appendImport([parseLine('kept', 'a'), parseLine('', 'empty')], many(2, 'new'), limits);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.lines.map(flatText)).toEqual(['kept', 'new 1', 'new 2']);
    expect(result.added).toBe(2);
  });
  it('fills the set exactly to the limit', () => {
    const result = appendImport(many(290, 'old'), many(10, 'new'), limits);
    expect(result.ok && result.lines).toHaveLength(300);
  });
  it('rejects an import past the room left and reports that room, rather than cutting it off', () => {
    expect(appendImport(many(290, 'old'), many(20, 'new'), limits)).toEqual({ ok: false, reason: 'set', room: 10 });
    expect(appendImport(many(300, 'old'), many(1, 'new'), limits)).toEqual({ ok: false, reason: 'set', room: 0 });
    expect(appendImport([], many(301, 'new'), limits)).toEqual({ ok: false, reason: 'set', room: 300 });
  });
  it('rejects the whole import when any line is longer than the line limit, and accepts a line exactly at it', () => {
    const atLimit = parseLine('a'.repeat(500), 'at');
    const overLimit = parseLine(`[[${'b'.repeat(10)}]] ${'a'.repeat(490)}`, 'over');
    expect(appendImport([parseLine('kept', 'a')], [parseLine('fine', 'f'), overLimit], limits)).toEqual({ ok: false, reason: 'line' });
    const result = appendImport([parseLine('kept', 'a')], [atLimit], limits);
    expect(result.ok && result.lines.map((each) => each.id)).toEqual(['a', 'at']);
  });
});

describe('blurKeepsEditorOpen', () => {
  it('keeps a new empty line open on blur, so tabbing past it keeps it', () => {
    expect(blurKeepsEditorOpen('', '')).toBe(true);
    expect(blurKeepsEditorOpen('', '   ')).toBe(true);
  });
  it('commits on blur when an existing line was cleared, so the clearing is not undone', () => {
    expect(blurKeepsEditorOpen('Whisk the [[eggs]].', '')).toBe(false);
    expect(blurKeepsEditorOpen('Whisk the [[eggs]].', '  ')).toBe(false);
  });
  it('commits on blur whenever the line has text', () => {
    expect(blurKeepsEditorOpen('', 'new text')).toBe(false);
    expect(blurKeepsEditorOpen('old', 'new')).toBe(false);
  });
  it('clearing an existing line and committing removes it from the set', () => {
    const set = [parseLine('one', 'a'), parseLine('two', 'b')];
    const result = applyEdit(set, 'a', '', { maxLines: 300, maxLine: 500, next: false });
    expect(result.ok && result.lines.map((each) => each.id)).toEqual(['b']);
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

describe('printed rows of a line', () => {
  const shortBlanks = (n: number, id = 'x') => parseLine(Array.from({ length: n }, () => '[[a]]').join(' '), id);
  it('counts each blank as its printed rule, so many short blanks take the rows they print on', () => {
    // 27 one-letter blanks read as 53 characters, but print as 27 rules three characters wide with a space between: two rows.
    expect(flatText(shortBlanks(27))).toHaveLength(53);
    expect(rowsFor(shortBlanks(27))).toBe(2);
    expect(rowsFor(line('Line 1 with a [[word]] in it'))).toBe(1);
  });
  it('wraps whole words at spaces rather than counting characters only', () => {
    const words = line(Array.from({ length: 12 }, () => 'abcdefghi').join(' '));
    // 12 nine-letter words and 11 spaces are 119 characters; wrapped whole they need three rows.
    expect(rowsFor(words)).toBe(3);
  });
  it('keeps a worksheet rule to one row, but lets a long answer in the key take the rows it wraps onto', () => {
    const long = line(`[[${'a'.repeat(200)}]]`);
    expect(rowsFor(long)).toBeLessThanOrEqual(2);
    expect(rowsFor(long, 0, true)).toBeGreaterThanOrEqual(4);
  });
  it('counts a long unbroken run of plain text (a web address) as the rows it wraps onto, as the printed row wraps it anywhere', () => {
    const url = line(`See https://example.org/${'a'.repeat(200)} first`);
    // The run alone is more than three full rows of 58 characters, so it can never be counted as one row and run off the page.
    expect(rowsFor(url)).toBeGreaterThanOrEqual(4);
  });
  it('never puts more rows on a worksheet page than it holds, with no bank or name lines', () => {
    const many = Array.from({ length: 15 }, (_, i) => shortBlanks(27, `l${i}`));
    const pages = paginate(many, { bankRows: [0] });
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.flat().map((l) => l.id)).toEqual(many.map((l) => l.id));
    // 18 rows a page; the first page also keeps 3 for its header and name lines.
    pages.forEach((page, i) => expect(page.reduce((sum, l) => sum + rowsFor(l), 0)).toBeLessThanOrEqual(i === 0 ? 15 : 18));
  });
  it('gives the answer key more pages when its answers wrap', () => {
    const long = Array.from({ length: 6 }, (_, i) => parseLine(`[[${'a'.repeat(200)}]]`, `k${i}`));
    expect(paginate(long, { bankRows: 0, answers: true }).length).toBeGreaterThan(paginate(long, { bankRows: 0 }).length);
  });
});

describe('committing a line editor', () => {
  const set = (n: number) => Array.from({ length: n }, (_, i) => parseLine(`line ${i}`, `s${i}`));
  const options = { maxLines: 300, maxLine: 500, next: false };
  it('puts the pasted lines in place of the edited one', () => {
    const result = applyEdit(set(3), 's1', 'one\ntwo', options);
    expect(result.ok && result.lines.map((l) => flatText(l))).toEqual(['line 0', 'one', 'two', 'line 2']);
    expect(result.ok && result.lines[1]!.id).toBe('s1');
  });
  it('rejects a paste that would pass the line limit and changes nothing, so no line is lost', () => {
    const start = [parseLine('', 'first')];
    const paste = Array.from({ length: 301 }, (_, i) => `row ${i}`).join('\n');
    expect(applyEdit(start, 'first', paste, options)).toEqual({ ok: false, reason: 'set' });
    expect(start).toHaveLength(1);
    const fits = applyEdit(start, 'first', Array.from({ length: 300 }, (_, i) => `row ${i}`).join('\n'), options);
    expect(fits.ok && fits.lines).toHaveLength(300);
  });
  it('counts the other lines already in the set against the limit', () => {
    const lines = set(299);
    expect(applyEdit(lines, 's0', 'a\nb', options)).toEqual({ ok: true, lines: expect.any(Array), follow: null });
    expect(applyEdit(lines, 's0', 'a\nb\nc', options)).toEqual({ ok: false, reason: 'set' });
  });
  it('rejects a line over the length limit', () => {
    expect(applyEdit(set(1), 's0', 'a'.repeat(501), options)).toEqual({ ok: false, reason: 'line' });
  });
  it('adds an empty line to write next only when the set has room for it', () => {
    const roomy = applyEdit(set(2), 's1', 'done', { ...options, next: true });
    expect(roomy.ok && roomy.follow).not.toBeNull();
    expect(roomy.ok && roomy.lines).toHaveLength(3);
    const full = applyEdit(set(300), 's299', 'done', { ...options, next: true });
    expect(full.ok && full.follow).toBeNull();
    expect(full.ok && full.lines).toHaveLength(300);
  });
});

describe('leaving the page', () => {
  const empty = [parseLine('', 'e')];
  it('warns about text still in the open editor, even before it is committed', () => {
    expect(hasUnsavedWork(empty, '')).toBe(false);
    expect(hasUnsavedWork(empty, '   ')).toBe(false);
    expect(hasUnsavedWork(empty, 'Whisk the eggs')).toBe(true);
  });
  it('warns about committed lines with text', () => {
    expect(hasUnsavedWork([line('Whisk the eggs')], '')).toBe(true);
  });
});
