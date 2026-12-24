import { describe, expect, it } from 'vitest';
import { parseLine } from '../../src/islands/fillin/model';
import type { Deck } from '../../src/islands/flashcards/deck';
import { parseSet } from '../../src/islands/organizer';
import { problemsOfQuiz, type Quiz } from '../../src/islands/practicequiz/quiz';
import { faultOf, MODES, openSource, planFor, viewOf, withEdits, type ModeId, type Plan, type Source, type View } from '../../src/islands/study-as/plan';
import type { ClozeItem, McqItem, StudyItem, TermItem } from '../../src/study-set/types';
import { validate } from '../../src/study-set/validate';

type Obj = Record<string, any>;
const NOW = '2026-12-24T08:00:00Z';
const open = (source: Source) => openSource(source, 'set-switch-01', NOW);
const plan = (source: Source, mode: ModeId) => planFor(open(source), mode);
const deck = (...pairs: Array<[string, string]>): Source => ({
  tool: 'cards', deck: { title: 'Neutral words', cards: pairs.map(([front, back], i) => ({ id: `card-${i + 1}`, front, back })), nextId: pairs.length + 1 } satisfies Deck,
});
const quizOf = (questions: Array<{ text: string; choices: string[]; right?: number[]; image?: string }>): Source => ({
  tool: 'quiz', quiz: { title: 'Neutral quiz', questions: questions.map(({ text, choices, right = [0], image = '' }, q) => ({
    id: `q${q}`, text, explanation: 'Because.', image, choices: choices.map((choice, c) => ({ id: `q${q}c${c}`, text: choice, correct: right.includes(c) })),
  })) } satisfies Quiz,
});
const fillIn = (...lines: string[]): Source => ({ tool: 'fill-in', fillIn: { title: 'Neutral lines', lines: lines.map((line, i) => parseLine(line, `fi-${i}`)) } });
const counts = (p: Plan) => [p.converted.length, p.defaulted.length, p.refused.length, p.tooLong.length];
const sizeOf = (view: View): number =>
  view.mode === 'quiz' ? view.quiz.questions.length : view.mode === 'fill-in' ? view.lines.length : view.mode === 'organizer' ? 1 : view.cards.length;
const capitals: Array<[string, string]> = [['France', 'Paris'], ['Japan', 'Tokyo'], ['Peru', 'Lima'], ['Kenya', 'Nairobi']];

const SOURCES: Record<string, Source> = {
  capitals: deck(...capitals),
  fruit: deck(['apple', 'fruit'], ['red', 'colour'], ['pear', 'fruit'], ['blue', 'colour']),
  messy: deck(['apple', ''], ['', 'fruit'], ['dash', '...'], ['bars', 'a|b'], ['long', 'x'.repeat(400)], ['very long', 'y'.repeat(1300)], ...capitals),
  quiz: quizOf([
    { text: 'Which one is a fruit?', choices: ['apple', 'red', 'Paris'] },
    { text: 'Pick two colours', choices: ['red', 'blue', 'pear'], right: [0, 1] },
    { text: 'No answer yet', choices: ['a', 'b'], right: [] },
    { text: 'With a picture', choices: ['yes', 'no'], image: 'data:image/png;base64,AA==' },
  ]),
  lines: fillIn('The sky is [[blue|azure]] and grass is [[green]].', 'A heading', 'An apple is a [[fruit]].', 'Paris is in [[France]].', 'Lima is in [[Peru]].'),
  empty: deck(),
};

describe('the modes', () => {
  it('leave out matching (hidden) and label it (no set can open it yet)', () => {
    expect(MODES.map((mode) => mode.id)).toEqual(['cards', 'learn', 'quiz', 'fill-in', 'organizer']);
  });
});

describe('planFor', () => {
  for (const [name, source] of Object.entries(SOURCES)) for (const { id, kind } of MODES) {
    it(`${name} as ${id}: every part is in one list, the tool opens every item, and the source is unchanged`, () => {
      const before = structuredClone(source);
      const opened = open(source);
      const setBefore = structuredClone(opened.set);
      const p = planFor(opened, id);
      const listed = [p.converted, p.defaulted, p.refused, p.tooLong].flat();
      expect(listed.map((row) => row.sourceId).sort()).toEqual([...opened.set.items.map((item) => item.id), ...opened.left.map((row) => row.sourceId)].sort());
      expect(listed).toHaveLength(p.total);
      for (const row of listed) expect(row.label).toMatch(/\S/);
      for (const row of [...p.defaulted, ...p.refused, ...p.tooLong]) expect(row.reason).toMatch(/\S/);
      for (const row of p.tooLong) expect(row.limit).toBeGreaterThan(0);
      expect(p.set.items.every((item) => item.kind === kind)).toBe(true);
      expect(p.set.items.length > 0).toBe(p.converted.length + p.defaulted.length > 0);
      expect(validate(p.set).filter((problem) => problem.level === 'error')).toEqual([]);
      if (p.set.items.length) {
        const view = viewOf(p.set, id);
        expect(sizeOf(view)).toBe(p.set.items.length);
        if (view.mode === 'quiz') expect(problemsOfQuiz(view.quiz)).toEqual([]);
        if (view.mode === 'organizer') expect(() => parseSet(view.sort)).not.toThrow();
      }
      expect(opened.set).toEqual(setBefore);
      expect(source).toEqual(before);
    });
  }

  it('cards as a quiz: all are filled in and shown for review', () => {
    const p = plan(SOURCES.capitals!, 'quiz');
    expect(counts(p)).toEqual([0, 4, 0, 0]);
    expect(p.review).toHaveLength(4);
  });

  it('cards that share answers as an organizer: one sort, reviewed once', () => {
    const p = plan(SOURCES.fruit!, 'organizer');
    expect(counts(p)).toEqual([0, 4, 0, 0]);
    expect(p.review).toHaveLength(1);
    expect(viewOf(p.set, 'organizer')).toMatchObject({ sort: { title: 'Neutral words', groups: [{ name: 'fruit' }, { name: 'colour' }] } });
  });

  it('one half-written card does not keep the others out of the organizer', () => {
    const p = plan(deck(['apple', 'fruit'], ['red', 'colour'], ['pear', 'fruit'], ['blue', 'colour'], ['half', '']), 'organizer');
    expect(counts(p)).toEqual([0, 4, 1, 0]);
    expect(p.refused).toEqual([{ sourceId: 'card-5', label: 'half', reason: 'One side is empty.' }]);
  });

  it('an organizer group name over the board limit is too long, and names it', () => {
    const long = 'g'.repeat(201);
    const p = plan(deck(['apple', long], ['red', 'colour'], ['pear', long], ['blue', 'colour']), 'organizer');
    expect(counts(p)).toEqual([0, 0, 0, 4]);
    expect(p.tooLong[0]).toMatchObject({ limit: 200 });
  });

  it('half-written cards and answers with nothing to type stay out of Learn', () => {
    const p = plan(SOURCES.messy!, 'learn');
    expect(p.refused.map((row) => row.label)).toEqual(['apple', 'fruit', 'dash']);
    expect(p.tooLong).toEqual([expect.objectContaining({ label: 'very long', limit: 1200 })]);
    expect(plan(SOURCES.messy!, 'cards').refused.map((row) => row.label)).toEqual(['apple', 'fruit']);
  });

  it('a line with no blank is reported, not lost', () => {
    const p = plan(SOURCES.lines!, 'cards');
    expect(p.refused).toEqual([{ sourceId: 'fi-1', label: 'A heading', reason: 'It has no blank.' }]);
    expect(p.set.items).toHaveLength(5);
  });

  it('pictures that stay behind are named', () => {
    expect(plan(SOURCES.quiz!, 'cards').notes).toContain('1 picture is not shown here.');
  });

  it('wrong choices that fill-in does not show are named', () => {
    expect(plan(SOURCES.quiz!, 'fill-in').notes.join()).toMatch(/wrong choices/);
  });

  it('past the most questions a quiz holds, whole cards stay out and are listed', () => {
    const p = plan(deck(...Array.from({ length: 103 }, (_, i): [string, string] => [`word ${i}`, `meaning ${i}`])), 'quiz');
    expect(p.set.items).toHaveLength(100);
    expect(p.refused.map((row) => row.label)).toEqual(['word 100', 'word 101', 'word 102']);
    expect(p.refused[0]!.reason).toContain('100');
  });

  it('a line whose cards or questions do not all fit is left out whole', () => {
    // 99 single lines, then one line with one blank each: the cap falls on whole sources.
    const p = plan(fillIn(...Array.from({ length: 101 }, (_, i) => `Item ${i} is [[word ${i}]].`)), 'quiz');
    expect(new Set(p.set.items.map((item) => item.derivedFrom)).size).toBe(p.defaulted.length);
    expect(counts(p)).toEqual([0, 100, 1, 0]);
  });
});

describe('changes to what we filled in', () => {
  it('change only the copy that is studied', () => {
    const opened = open(SOURCES.capitals!);
    const before = structuredClone(opened.set);
    const p = planFor(opened, 'quiz');
    const first = p.set.items[0] as McqItem;
    const edited = { ...first, stem: 'Capital of France' };
    const view = viewOf(withEdits(p.set, new Map<string, StudyItem>([[first.id, edited]])), 'quiz') as Extract<View, { mode: 'quiz' }>;
    expect(view.quiz.questions[0]!.text).toBe('Capital of France');
    expect((p.set.items[0] as McqItem).stem).toBe('France');
    expect(opened.set).toEqual(before);
  });

  it('are checked before they are kept', () => {
    const mcq = plan(SOURCES.capitals!, 'quiz').set.items[0] as McqItem;
    const choices = (change: (list: McqItem['choices']) => void): StudyItem => {
      const next = structuredClone(mcq);
      change(next.choices);
      return next;
    };
    expect(faultOf(mcq, 'quiz')).toBeUndefined();
    expect(faultOf(choices((list) => { list[0]!.text = ' '; }), 'quiz')?.reason).toMatch(/empty/);
    expect(faultOf(choices((list) => { list[0]!.text = list[1]!.text.toUpperCase(); }), 'quiz')?.reason).toMatch(/read the same/);
    expect(faultOf(choices((list) => { list[0]!.text = 'z'.repeat(301); }), 'quiz')).toMatchObject({ limit: 300 });
    const cloze = plan(SOURCES.capitals!, 'fill-in').set.items[0] as ClozeItem;
    expect(faultOf({ ...cloze, text: 'No blank here' }, 'fill-in')?.reason).toMatch(/no blank/);
    const card = plan(SOURCES.quiz!, 'cards').set.items[0] as TermItem;
    expect(faultOf({ ...card, back: '' } as Obj as StudyItem, 'cards')?.reason).toMatch(/empty/);
  });
});
