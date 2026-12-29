import { describe, expect, it } from 'vitest';
import { parseLine } from '../../src/islands/fillin/model';
import { deckToSet } from '../../src/study-set/adapters/flashcards';
import { convertSet } from '../../src/study-set/convert';
import { isClean, readSource, reportFor, type Report } from '../../src/study-set/importer';
import { fillInCsv } from '../../src/study-set/older/fill-in';

const NOW = '2026-12-24T10:00:00Z';
const INFO = { id: 'fill-in-two-col', now: NOW };

function importFillIn(text: string, name: string | null = 'terms.csv'): Report {
  const read = readSource({ text, name }, 'fill-in', INFO);
  if (!read.ok) throw new Error(read.errors.join(' '));
  return reportFor(read, 'fill-in');
}

describe('fill-in two-column CSV import (Worker 3, #1694)', () => {
  it('pairs Term,Definition rows the same way convert.ts turns flashcards into fill-in and notes the skipped header', () => {
    const csv = 'Term,Definition\nWhisk,Beats eggs\nLadle,Serves soup';
    const report = importFillIn(csv);

    const expected = convertSet(
      deckToSet({
        title: '',
        nextId: 1,
        cards: [
          { id: 'c1', front: 'Whisk', back: 'Beats eggs' },
          { id: 'c2', front: 'Ladle', back: 'Serves soup' },
        ],
      }, INFO),
      'cloze',
    );

    expect(report.carried).toEqual([]);
    expect(report.unread).toEqual([]);
    expect(report.filled).toHaveLength(2);
    expect(report.set.items.map((item) => (item.kind === 'cloze' ? item.text : ''))).toEqual(
      expected.set.items.map((item) => (item.kind === 'cloze' ? item.text : '')),
    );
    expect(report.notes).toEqual(['Row 1: header row (Term, Definition) was left out.']);
  });

  it('notes the skipped header row for front,back in fill-in as well', () => {
    const report = importFillIn('front,back\nWhisk,Beats eggs');
    expect(report.filled).toHaveLength(1);
    expect(report.filled[0]!.items[0]).toMatchObject({ kind: 'cloze', text: 'Whisk: [[Beats eggs]]' });
    expect(report.notes).toEqual(['Row 1: header row (front, back) was left out.']);
  });

  it('pairs a headerless two-column CSV without dropping the first row', () => {
    const report = importFillIn('Whisk,Beats eggs\nLadle,Serves soup');
    expect(report.notes).toEqual([]);
    expect(report.unread).toEqual([]);
    expect(report.set.items.map((item) => (item.kind === 'cloze' ? item.text : ''))).toEqual([
      'Whisk: [[Beats eggs]]',
      'Ladle: [[Serves soup]]',
    ]);
  });

  it('names extra columns, incomplete rows, and unwritable blanks instead of dropping them silently', () => {
    const csv = [
      'Term,Definition,Notes',
      'Whisk,Beats eggs,by hand',
      'Only term,',
      ',Only definition',
      'Pipe,a|b',
    ].join('\n');
    const report = importFillIn(csv);

    expect(report.set.items).toHaveLength(1);
    expect(report.set.items[0]).toMatchObject({ kind: 'cloze', text: 'Whisk: [[Beats eggs]]' });
    expect(report.notes).toEqual([
      'Row 1: header row (Term, Definition, Notes) was left out.',
      'Row 2: only the first 2 columns are used, so this was left out: by hand',
    ]);
    expect(report.unread).toEqual([
      { text: 'Only term', reason: 'The second column is empty.' },
      { text: 'Only definition', reason: 'The first column is empty.' },
    ]);
    expect(report.refused).toHaveLength(1);
    expect(report.refused[0]!.reason).toContain('brackets or a bar');
  });

  it('keeps one-column files, fill-in exports, and pasted text reading exactly as before', () => {
    const oneCol = importFillIn('A heading\nAnother line');
    expect(oneCol.carried.map(({ text }) => text)).toEqual(['A heading', 'Another line']);
    expect(isClean(oneCol)).toBe(true);

    const exported = importFillIn(fillInCsv([parseLine('Stir the [[soup|broth]].', 'l1'), parseLine('Plain note', 'l2')]));
    expect(exported.carried.map(({ text }) => text)).toEqual(['Stir the [[soup|broth]].', 'Plain note']);
    expect(isClean(exported)).toBe(true);

    const pasted = importFillIn('Term,Definition\nWhisk,Beats eggs', null);
    expect(pasted.carried.map(({ text }) => text)).toEqual(['Term,Definition', 'Whisk,Beats eggs']);
    expect(isClean(pasted)).toBe(true);
  });
});
