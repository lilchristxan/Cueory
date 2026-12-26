import { describe, expect, it } from 'vitest';
import { newId, parseLine, serializeLine } from '../../src/islands/fillin/model';
import type { Deck } from '../../src/islands/flashcards/deck';
import { exportPagesJson } from '../../src/islands/notebook/io';
import { inferType, type Quiz } from '../../src/islands/practicequiz/quiz';
import { exportCsv, type CsvShape } from '../../src/study-set/csv';
import { exportFiles } from '../../src/study-set/exporter';
import { editFields, isClean, problemWith, readSource, reportFor, sizeProblem, typeProblem, type Report } from '../../src/study-set/importer';
import { parse, serialize } from '../../src/study-set/json';
import { guardCell, unguardCell } from '../../src/study-set/older/cells';
import { fillInCsv } from '../../src/study-set/older/fill-in';
import { flashcardsCsv } from '../../src/study-set/older/flashcards';
import { quizCsv } from '../../src/study-set/older/quiz';
import { toolFor, type Mode } from '../../src/study-set/tools';
import type { ClozeItem, McqItem, NoteItem, StudyItem, StudySet, TermItem } from '../../src/study-set/types';

const now = '2026-12-24T10:00:00Z';
const info = { id: 'set-import-test', now };
const base = { status: 'draft' as const, tags: [], sourceIds: [], created: now, updated: now };
const term = (id: string, front: string, back: string, more: Partial<TermItem> = {}): TermItem => ({ ...base, id, kind: 'term', front, back, ...more });
const mcq = (id: string, stem: string, texts: string[], answer: string[], more: Partial<McqItem> = {}): McqItem => ({
  ...base, id, kind: 'mcq', stem, answerType: answer.length > 1 ? 'multiple' : 'single',
  choices: texts.map((text, i) => ({ id: (['a', 'b', 'c', 'd', 'e'] as const)[i]!, text })), answer, rationale: '', choiceRationales: {}, ...more,
});
const cloze = (id: string, text: string, distractors: string[] = []): ClozeItem => ({ ...base, id, kind: 'cloze', text, distractors });
const note = (id: string, title: string, more: Partial<NoteItem> = {}): NoteItem => ({ ...base, id, kind: 'note', title, doc: null, courseId: 'med-surg-1', trashed: false, ...more });
const setOf = (items: StudyItem[], more: Partial<StudySet> = {}): StudySet => ({
  format: 'cueory-study-set', version: 1, id: 'set-kitchen-1', title: 'Kitchen', description: '', language: 'en', created: now, updated: now,
  author: { name: '', origin: 'user' }, sample: false, scope: { course: '', module: '', objectives: [] }, tags: [], sources: [], assets: [], items, ...more,
});

function report(text: string, mode: Mode, name: string | null = 'file.csv', room?: number): Report {
  const read = readSource({ text, name }, mode, info);
  if (!read.ok) throw new Error(read.errors.join(' '));
  return reportFor(read, mode, room);
}
const errors = (text: string, mode: Mode, name: string | null = 'file.csv') => {
  const read = readSource({ text, name }, mode, info);
  return read.ok ? [] : read.errors;
};
const adds = (r: Report): number =>
  new Set(r.set.items.map((item) => item.derivedFrom ?? item.id)).size;
const json = (set: StudySet, mode: Mode) => report(serialize(set), mode, 'kitchen.cueory.json');

const mixed = setOf([
  term('t1', 'Whisk', 'Beats eggs'), term('t2', 'Ladle', 'Serves soup'), term('t3', 'Tongs', 'Grips food'), term('t4', 'Peeler', 'Peels skin'),
  mcq('m1', 'Which tool flips food?', ['Spatula', 'Whisk', 'Zester'], ['a']),
  cloze('c1', 'Stir the [[soup]] with a [[spoon]].'),
  { ...base, id: 's1', kind: 'sort', groups: [{ id: 'g1', name: 'Hot' }, { id: 'g2', name: 'Cold' }], entries: ['Soup', 'Tea', 'Ice', 'Salad'].map((text, i) => ({ id: `e${i}`, text, group: i < 2 ? 'g1' : 'g2' })) } as StudyItem,
  note('n1', 'A note'),
  { ...base, id: 'x1', kind: 'later-kind', extra: 1 } as StudyItem,
]);

describe('every item of a set is accounted for in every tool', () => {
  it.each(['flashcards', 'quiz', 'fill-in', 'notebook'] as const)('%s', (mode) => {
    const r = json(mixed, mode);
    const left = r.refused.length + r.tooLong.length + r.unread.length + r.full.length;
    expect(adds(r) + left).toBe(mixed.items.length);
    expect(r.total).toBe(mixed.items.length);
    expect(new Set(r.set.items.map(({ kind }) => kind))).toEqual(new Set([toolFor(mode).kind]));
    for (const row of [...r.refused, ...r.tooLong]) expect(row.reason).toMatch(/\.$/);
  });

  it('puts what was made up under its own heading, with the reason', () => {
    const r = json(mixed, 'flashcards');
    expect(r.carried.map(({ text }) => text)).toEqual(['Whisk', 'Ladle', 'Tongs', 'Peeler', 'Soup', 'Tea', 'Ice', 'Salad']);
    expect(r.filled.map(({ sourceId, items, reason }) => [sourceId, items.length, reason])).toEqual([['m1', 1, 'The wrong choices were left out.'], ['c1', 2, 'Each blank became its own card.']]);
    expect(r.refused.map(({ text }) => text)).toEqual(['A note', 'x1']);
    expect(isClean(r)).toBe(false);
  });

  it('lists an item over a limit with the limit, and never cuts it', () => {
    const long = 'a'.repeat(301);
    const r = json(setOf([term('t1', 'A', long), term('t2', 'B', 'b'), term('t3', 'C', 'c'), term('t4', 'D', 'd'), term('t5', 'E', 'e')]), 'quiz');
    expect(r.tooLong).toEqual([{ text: 'A', reason: 'The answer is too long to be a choice (limit 300).' }]);
    expect(r.filled).toHaveLength(4);
  });

  it("applies the quiz's own lower limits", () => {
    const r = json(setOf([mcq('m1', 'q'.repeat(501), ['A', 'B'], ['a']), mcq('m2', 'Fine', ['A', 'B'], ['a'])]), 'quiz');
    expect(r.tooLong.map(({ reason }) => reason)).toEqual(['The question is too long (limit 500).']);
    expect(r.set.items.map(({ id }) => id)).toEqual(['m2']);
    expect(r.total).toBe(2);
  });

  it('names the details a tool has no place for', () => {
    const set = setOf([term('t1', 'Whisk', 'Beats eggs', { hint: 'Wire', tags: ['tools'], blank: 'eggs' })], { description: 'Tools', sources: [{ id: 's1', title: 'Book', url: 'https://example.com', license: '' }] });
    expect(json(set, 'flashcards').left).toEqual(['the description', '1 source', '1 hint', '1 tag list', '1 marked word']);
  });

  it('names a card front that a marked word leaves behind', () => {
    const r = json(setOf([term('t1', 'Whisk', 'Beats eggs', { blank: 'eggs' })]), 'fill-in');
    expect(r.carried).toEqual([{ text: 'Beats [[eggs]]' }]);
    expect(r.left).toEqual(['1 card front']);
  });

  it('lists fill-in lines without a blank when another tool opens the set', () => {
    const set = toolFor('fill-in').toSet({ title: 'Lines', lines: [parseLine('A heading', newId()), parseLine('Stir the [[soup]].', newId())] }, info).set;
    const r = json(set, 'flashcards');
    expect(r.refused).toEqual([{ text: 'A heading', reason: 'It has no blank that can be read.' }]);
    expect(r.total).toBe(2);
    expect(json(set, 'fill-in').carried.map(({ text }) => text)).toEqual(['A heading', 'Stir the [[soup]].']);
  });
});

describe('older CSV files', () => {
  it('reads each one in its own tool with nothing to report', () => {
    const cards = report('front,back\r\nWhisk,Beats eggs\r\nOnly a front,', 'flashcards');
    expect(cards.carried).toEqual([{ text: 'Whisk', detail: 'Beats eggs' }, { text: 'Only a front', detail: '' }]);
    expect(isClean(cards)).toBe(true);
    const lines = report('Stir the [[soup|broth]].\nA heading', 'fill-in');
    expect(lines.carried.map(({ text }) => text)).toEqual(['Stir the [[soup|broth]].', 'A heading']);
    expect(isClean(lines)).toBe(true);
    const quiz = report('question,option 1,option 2,correct,explanation\nWhich?,A,B,2,Because', 'quiz');
    expect(quiz.set.items[0]).toMatchObject({ kind: 'mcq', stem: 'Which?', answer: ['b'], rationale: 'Because' });
    expect(isClean(quiz)).toBe(true);
  });

  it('reads each one in the other tools instead of taking its header for a card', () => {
    expect(report('question,option 1,option 2,correct,explanation\nWhich?,A,B,2,', 'flashcards').filled[0]!.items[0]).toMatchObject({ front: 'Which?', back: 'B' });
    expect(report('front,back\nWhisk,Beats eggs', 'fill-in').filled[0]!.items[0]).toMatchObject({ text: 'Whisk: [[Beats eggs]]' });
    expect(report(fillInCsv([parseLine('Stir the [[soup]].', 'l1')]), 'flashcards').filled[0]!.items[0]).toMatchObject({ front: 'Stir the ____.', back: 'soup' });
    expect(report('text,group\nSoup,Hot\nIce,Cold', 'flashcards').carried).toEqual([{ text: 'Soup', detail: 'Hot' }, { text: 'Ice', detail: 'Cold' }]);
  });

  it('keeps square brackets in a card as text', () => {
    expect(report('Whisk,Beats [[eggs]]\n[[Ladle]],Serves soup', 'flashcards').carried).toEqual([{ text: 'Whisk', detail: 'Beats [[eggs]]' }, { text: '[[Ladle]]', detail: 'Serves soup' }]);
  });

  it('says what an extra column held', () => {
    expect(report('Whisk,Beats eggs,by hand', 'flashcards').notes).toEqual(['Row 1: only the first 2 columns are used, so this was left out: by hand']);
    expect(report('Whisk the [[eggs]], then rest', 'fill-in').notes).toEqual(['Row 1: only the first column is used, so this was left out: then rest']);
    expect(report('Whisk,Beats eggs,by hand', 'fill-in').notes).toEqual(['Row 1: only the first 2 columns are used, so this was left out: by hand']);
    expect(report('Whisk the eggs, then rest', 'fill-in', null).carried).toEqual([{ text: 'Whisk the eggs, then rest' }]);
  });

  it('counts a quiz row it cannot read, with the reason in words', () => {
    const r = report('question,option 1,option 2,correct,explanation\nWhich?,A,B,,\n,A,B,1,\nFine?,A,B,1,', 'quiz');
    expect(r.unread).toHaveLength(2);
    expect(r.unread[1]!.reason).toMatch(/^The question /);
    expect(r.total).toBe(3);
  });

  it.each(['-ish', '=1+1', '+5', '@home', "'-ish", "''=x"])('brings %s back unchanged from the older files', (text) => {
    expect(unguardCell(guardCell(text))).toBe(text);
    expect(guardCell(text)).toMatch(/^'/);
    expect(report(flashcardsCsv([{ front: text, back: text }]), 'flashcards').carried).toEqual([{ text, detail: text }]);
    expect(report(fillInCsv([parseLine(`${text} [[word]]`, 'l1')]), 'fill-in').carried).toEqual([{ text: `${text} [[word]]` }]);
    const quiz: Quiz = { title: '', questions: [{ id: 'q1', text, explanation: text, image: '', choices: [{ id: 'c1', text, correct: true }, { id: 'c2', text: 'Other', correct: false }] }] };
    expect(report(quizCsv(quiz), 'quiz').set.items[0]).toMatchObject({ stem: text, rationale: text, choices: [{ text }, { text: 'Other' }] });
  });

  it('leaves an apostrophe in a file from before the guard alone, and marks a guarded file the way the set writer does', () => {
    expect(report("front,back\r\n'-ish,'+5", 'flashcards').carried).toEqual([{ text: "'-ish", detail: "'+5" }]);
    expect(report("'-ish [[word]]", 'fill-in').carried).toEqual([{ text: "'-ish [[word]]" }]);
    const set = setOf([term('t1', '-ish', "'=1"), cloze('c1', '+5 [[word]]')]);
    expect(`${flashcardsCsv([{ front: '-ish', back: "'=1" }])}\r\n`).toBe(exportCsv(set, 'flashcards').csv);
    expect(fillInCsv([parseLine('+5 [[word]]', 'l1')])).toBe(exportCsv(set, 'fill-in').csv);
    expect(flashcardsCsv([{ front: 'Whisk', back: 'Beats eggs' }])).toBe('front,back\r\nWhisk,Beats eggs');
    const quiz: Quiz = { title: '', questions: [{ id: 'q1', text: "'=1", explanation: '', image: '', choices: [{ id: 'c1', text: '-ish', correct: true }, { id: 'c2', text: 'B', correct: false }] }] };
    expect(quizCsv(quiz)).toBe(exportCsv(setOf([mcq('m1', "'=1", ['-ish', 'B'], ['a'])]), 'quiz').csv);
  });

  it('takes the guard off the files the study-set writer makes', () => {
    const set = setOf([term('t1', '-ish', '+5'), cloze('c1', '-ish [[word]]'), mcq('m1', '-ish', ['=1', 'B'], ['a'])]);
    const csv = (shape: CsvShape) => exportCsv(set, shape).csv;
    expect(csv('flashcards')).toContain("'-ish");
    expect(report(csv('flashcards'), 'flashcards').carried).toEqual([{ text: '-ish', detail: '+5' }]);
    expect(report(csv('fill-in'), 'fill-in').carried).toEqual([{ text: '-ish [[word]]' }]);
    expect(report(csv('quiz'), 'quiz').set.items[0]).toMatchObject({ stem: '-ish', choices: [{ text: '=1' }, { text: 'B' }] });
    expect(report(csv('set'), 'flashcards').carried[0]).toEqual({ text: '-ish', detail: '+5' });
  });
});

describe('more lines than fill-in holds', () => {
  const total = 305;
  it.each([
    ['cloze items', Array.from({ length: total }, (_, i) => `Line ${i} [[word]]`)],
    ['lines without a blank', Array.from({ length: total }, (_, i) => `Line ${i}`)],
  ])('lists every one of the %s past the limit', (_, lines) => {
    const r = report(lines.join('\n'), 'fill-in');
    expect(r.carried).toHaveLength(300);
    expect(r.refused).toEqual([]);
    expect(r.full).toHaveLength(5);
    expect(r.full[0]).toEqual({ text: lines[300], reason: 'A fill-in holds up to 300 lines.' });
    expect(r.total).toBe(total);
    expect(toolFor('fill-in').fromSet(r.set).lines).toHaveLength(300);
  });
});

describe('files that cannot be used', () => {
  it('says why in plain words', () => {
    expect(errors('', 'flashcards')).toEqual(['This file is empty.']);
    expect(errors('front,back\n', 'flashcards')).toEqual(['This file has no cards.']);
    expect(errors('a\0b', 'flashcards')).toEqual(['This is not a text file.']);
    expect(errors('{"a":1}', 'quiz', 'x.json')).toEqual(['This is not a Cueory study set.']);
    expect(errors('{"a":', 'quiz', 'x.json')).toEqual(['This file is not readable JSON.']);
    expect(errors('a,b\n1,2', 'quiz')).toEqual(['The first row needs a "question" column.']);
    expect(errors(serialize(mixed).replace('"version": 1', '"version": 9'), 'quiz', 'x.json')[0]).toContain('newer version');
    expect(errors(serialize(setOf([term('t1', '', 'B')])), 'flashcards', 'x.json')).toEqual(['Item 1: The front needs at least 1 character.']);
    expect(sizeProblem('a.csv', 2 * 1024 * 1024 + 1)).toBe('This file is larger than 2 MB.');
    expect(sizeProblem('a.cueory.json', 8 * 1024 * 1024)).toBeUndefined();
    expect(typeProblem('a.png', 'quiz')).toBe('Use a .cueory.json, .csv, .tsv or .txt file.');
    expect(typeProblem('A.CSV', 'quiz')).toBeUndefined();
    expect(typeProblem('download', 'quiz')).toBeUndefined();
  });

  it('warns about letters that were lost in another encoding', () => {
    expect(report('Caf\uFFFD,A place', 'flashcards').notes[0]).toContain('UTF-8');
  });
});

describe('adding to a tool', () => {
  it('gives everything new ids and keeps one-answer select-all questions', () => {
    const native = toolFor('quiz').fromSet(json(setOf([mcq('m1', 'Pick all', ['A', 'B'], ['a'], { answerType: 'multiple' })]), 'quiz').set);
    expect(native.questions[0]!.id).not.toBe('m1');
    expect(inferType(native.questions[0]!)).toBe('multiple');
  });

  it('does not take a placeholder for a title', () => {
    expect(toolFor('flashcards').fromSet(report('kind,front,back\nterm,A,B', 'flashcards').set).title).toBe('');
    expect(toolFor('flashcards').fromSet(json(mixed, 'flashcards').set).title).toBe('Kitchen');
  });

  it('keeps child pages under their parent', () => {
    const { pages } = toolFor('notebook').fromSet(json(setOf([note('n1', 'Parent'), note('n2', 'Child', { parentId: 'n1' })]), 'notebook').set);
    expect(pages.map(({ title }) => title)).toEqual(['Parent', 'Child']);
    expect(pages[1]!.parentId).toBe(pages[0]!.id);
    expect(pages[0]!.id).not.toBe('n1');
  });

  it('reads the older notebook backup and Markdown', () => {
    const pages = [{ id: 'p1', title: 'One', courseId: 'fundamentals', parentId: null, doc: null, trashed: false }];
    const backup = report(exportPagesJson(pages), 'notebook', 'cueory-notebook.json');
    expect([backup.carried, isClean(backup)]).toEqual([[{ text: 'One' }], true]);
    expect(report('# Soup\n\nStir.', 'notebook', 'soup.md').carried).toEqual([{ text: 'Soup' }]);
  });

  it('checks a changed item before it goes in', () => {
    const r = json(mixed, 'fill-in');
    const item = r.filled[0]!.items[0]!;
    const [field] = editFields(item);
    expect(problemWith(field!.set('No blank here'), r.set, 'fill-in')).toBe('The text needs at least one [[blank]].');
    expect(problemWith(field!.set('One [[blank]]'), r.set, 'fill-in')).toBeUndefined();
  });
});

describe('export', () => {
  const deck: Deck = { title: 'Kitchen tools', nextId: 3, cards: [{ id: 'card-1', front: 'Whisk', back: 'Beats eggs' }, { id: 'card-2', front: '', back: '' }] };

  it('offers the study set first, and it opens again as it was', () => {
    const files = exportFiles('flashcards', deck, info);
    expect(files.map(({ id, filename }) => [id, filename])).toEqual([['json', 'kitchen-tools.cueory.json'], ['csv', 'kitchen-tools.csv'], ['older', 'kitchen-tools-flashcards.csv']]);
    expect(files.map(({ left }) => left)).toEqual([[], [], ['Not exported: the title.']]);
    const parsed = parse(files[0]!.text);
    expect(parsed.ok && parsed.set.items).toMatchObject([{ front: 'Whisk', back: 'Beats eggs' }]);
    expect(report(files[1]!.text, 'flashcards').set.title).toBe('Kitchen tools');
  });

  it('does not write a set that could not be opened again, and says what to finish', () => {
    const files = exportFiles('flashcards', { ...deck, cards: [{ id: 'card-1', front: 'Whisk', back: '' }] }, info);
    expect(files.map(({ blocked }) => blocked)).toEqual([['Whisk: The back needs at least 1 character.'], ['Whisk: The back needs at least 1 character.'], []]);
    expect(exportFiles('flashcards', { ...deck, cards: [] }, info).every(({ blocked }) => blocked.length === 1)).toBe(true);
  });

  it('counts pictures and lines that a file has no place for', () => {
    const quiz: Quiz = { title: '', questions: [{ id: 'q1', text: 'Which?', explanation: '', image: 'data:image/png;base64,AA', choices: [{ id: 'c1', text: 'A', correct: true }, { id: 'c2', text: 'B', correct: false }] }] };
    expect(exportFiles('quiz', quiz, info).map(({ left }) => left)).toEqual([['Not exported: 1 picture.'], ['Not exported: 1 picture.'], ['Not exported: 1 picture.']]);
    const lines = [parseLine('A heading', 'l1'), parseLine('Stir the [[soup]].', 'l2')];
    const files = exportFiles('fill-in', { title: '', lines }, info);
    expect(files.map(({ left }) => left)).toEqual([[], ['Not exported: 1 line without a blank that can be read.'], []]);
    expect(toolFor('fill-in').fromSet(report(files[0]!.text, 'fill-in', 'a.json').set).lines.map(serializeLine)).toEqual(['A heading', 'Stir the [[soup]].']);
  });
});

describe('more questions than the quiz has room for', () => {
  const set = setOf([
    term('t1', 'Whisk', 'Beats eggs'), term('t2', 'Ladle', 'Serves soup'), term('t3', 'Tongs', 'Grips food'), term('t4', 'Peeler', 'Peels skin'),
    mcq('m1', 'Which tool flips food?', ['Spatula', 'Whisk'], ['a']), cloze('c1', 'Stir the [[soup]].', ['salad', 'bread']), note('n1', 'A note'),
  ]);

  it('names every item that does not fit, and only lists what will be added as carried over or filled in', () => {
    const r = report(serialize(set), 'quiz', 'a.json', 3);
    expect(r.set.items.map(({ derivedFrom, id }) => derivedFrom ?? id)).toEqual(['t1', 't2', 't3']);
    expect(r.carried).toEqual([]);
    expect(r.filled.map(({ sourceId }) => sourceId)).toEqual(['t1', 't2', 't3']);
    expect(r.full.map(({ text }) => text)).toEqual(['Peeler', 'Which tool flips food?', 'Stir the ____.']);
    expect(new Set(r.full.map(({ reason }) => reason))).toEqual(new Set(['A quiz holds up to 100 questions.']));
    expect(r.refused.map(({ text }) => text)).toEqual(['A note']);
    expect(isClean(r)).toBe(false);
  });

  it('has nothing to name when everything fits', () => {
    expect(report(serialize(set), 'quiz', 'a.json', 6).full).toEqual([]);
  });

  it('reads 2,000 cards into the quiz quickly', () => {
    const cards = setOf(Array.from({ length: 2000 }, (_, i) => term(`t${i}`, `Front ${i}`, `Back ${i}`)));
    const text = serialize(cards);
    const start = performance.now();
    expect(report(text, 'quiz', 'a.json', 100).full).toHaveLength(1900);
    expect(performance.now() - start).toBeLessThan(5000);
  });
});

describe('words a student reads', () => {
  const reasons = (item: StudyItem, mode: Mode) => json(setOf([item]), mode).refused.map(({ reason }) => reason);
  it('say which kind cannot become which', () => {
    expect(reasons(note('n1', 'A'), 'quiz')).toEqual(['Notebook pages cannot become questions.']);
    expect(reasons(note('n1', 'A'), 'flashcards')).toEqual(['Notebook pages cannot become cards.']);
    expect(reasons(term('t1', 'A', 'B'), 'notebook')).toEqual(['Cards cannot become notebook pages.']);
    expect(reasons(mcq('m1', 'Q', ['A', 'B'], ['a']), 'notebook')).toEqual(['Questions cannot become notebook pages.']);
    expect(reasons({ ...base, id: 'x1', kind: 'later-kind' } as StudyItem, 'quiz')).toEqual(['Cueory cannot use this kind of item here.']);
  });
});

it('reads a .tsv file by its tabs, even with a comma in the header', () => {
  const tsv = 'question\toption 1\toption 2\tcorrect\texplanation\tnotes, mine\nWhich, exactly?\tYes, this\tNo\t1\tWhy, then\t';
  expect(report(tsv, 'quiz', 'quiz.tsv').set.items[0]).toMatchObject({ stem: 'Which, exactly?', rationale: 'Why, then', choices: [{ text: 'Yes, this' }, { text: 'No' }] });
  expect(report('Whisk, wire\tBeats eggs', 'flashcards', 'cards.tsv').carried).toEqual([{ text: 'Whisk, wire', detail: 'Beats eggs' }]);
  expect(report('Whisk,Beats eggs', 'flashcards', 'cards.tsv').carried).toEqual([{ text: 'Whisk', detail: 'Beats eggs' }]);
});
