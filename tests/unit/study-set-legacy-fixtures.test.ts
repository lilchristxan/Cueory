import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { csvToCards } from '../../src/islands/flashcards/csv';
import { fromCsv } from '../../src/islands/fillin/csv';
import { serializeLine } from '../../src/islands/fillin/model';
import { csvToQuestions } from '../../src/islands/practicequiz/csv';
import { readSetCsv } from '../../src/study-set/csv';
import { parse, serialize } from '../../src/study-set/json';
import type { ClozeItem, McqItem, TermItem } from '../../src/study-set/types';

/** Files as older Cueory tools and spreadsheet apps write them, each with the set it should become (see the README there). */
const folder = fileURLToPath(new URL('../fixtures/study-set/legacy/', import.meta.url));
const names = readdirSync(folder);
const tables = names.filter((name) => /\.[ct]sv$/.test(name)).sort();
const text = (name: string): string => readFileSync(`${folder}${name}`, 'utf8');
const base = (name: string): string => name.replace(/\.[ct]sv$/, '');
const read = (name: string) => {
  const result = readSetCsv(text(name), { id: `set-${base(name)}`, now: '2026-12-24T00:00:00Z' });
  if (!result.ok) throw new Error(`${name}: ${result.error}`);
  return result;
};

describe('older and spreadsheet CSV files', () => {
  it('come in pairs, and every pair is tested', () => {
    expect(names.filter((name) => name.endsWith('.cueory.json')).sort()).toEqual(tables.map((name) => `${base(name)}.cueory.json`).sort());
    expect(tables.length).toBeGreaterThan(15);
  });

  it.each(tables)('%s becomes exactly its study set, with nothing skipped or changed', (name) => {
    const wanted = text(`${base(name)}.cueory.json`);
    expect(parse(wanted)).toMatchObject({ ok: true, problems: [] });
    const { set, skipped, notes } = read(name);
    expect(JSON.parse(serialize(set))).toEqual(JSON.parse(wanted));
    expect(serialize(set)).toBe(wanted);
    expect([skipped, notes]).toEqual([[], []]);
  });

  it('kept their byte order marks, line ends and tabs on the way through git', () => {
    for (const name of tables.filter((entry) => entry.includes('excel'))) expect(text(name).startsWith('\uFEFF'), name).toBe(true);
    for (const name of tables.filter((entry) => entry.includes('old-mac'))) expect(text(name), name).toMatch(/^[^\n]*\r[^\n]*$/);
    for (const name of tables.filter((entry) => entry.endsWith('.tsv'))) expect(text(name).split('\n')[0], name).toContain('\t');
    for (const name of ['flashcards.csv', 'quiz.csv', 'fill-in.csv']) expect(text(name), name).toContain('\r\n');
  });

  it('the files of the older tools read the same in those tools', () => {
    expect((read('flashcards.csv').set.items as TermItem[]).map(({ front, back }) => ({ front, back }))).toEqual(csvToCards(text('flashcards.csv')).cards);
    expect((read('quiz.csv').set.items as McqItem[]).map((item) => [item.stem, item.rationale, item.choices.map((choice) => [choice.text, item.answer.includes(choice.id)])]))
      .toEqual(csvToQuestions(text('quiz.csv')).questions.map((question) => [question.text, question.explanation, question.choices.map((choice) => [choice.text, choice.correct])]));
    expect((read('fill-in.csv').set.items as ClozeItem[]).map((item) => item.text)).toEqual(fromCsv(text('fill-in.csv')).map(serializeLine));
  });
});
