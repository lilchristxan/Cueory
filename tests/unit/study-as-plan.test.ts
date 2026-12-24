import { describe, expect, it } from 'vitest';
import { parseLine } from '../../src/islands/fillin/model';
import type { Deck } from '../../src/islands/flashcards/deck';
import { submit, startLearn, pickChoices, type LearnCard } from '../../src/islands/learn';
import { parseSet } from '../../src/islands/organizer';
import { problemsOfQuiz, type Quiz } from '../../src/islands/practicequiz/quiz';
import { faultOf, MODES, modesFor, openSource, planFor, viewOf, withEdits, type ModeId, type Plan, type Source, type View } from '../../src/islands/study-as/plan';
import { forgetStale, keepEdit, newKept, resolveKept } from '../../src/islands/study-as/kept';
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

describe('modesFor', () => {
  it('lists only tools some rule can open the set in, without the builder’s own', () => {
    const ids = (tool: Source['tool']) => modesFor(tool).map((mode) => mode.id);
    expect(ids('cards')).toEqual(['learn', 'quiz', 'fill-in', 'organizer']);
    expect(ids('quiz')).toEqual(['cards', 'learn', 'fill-in']);
    expect(ids('fill-in')).toEqual(['cards', 'learn', 'quiz']);
  });
});

describe('other accepted answers in Learn', () => {
  const cardsOf = (line: string) => (viewOf(plan(fillIn(line, 'The sky is [[blue]].'), 'learn').set, 'learn') as Extract<View, { mode: 'learn' }>).cards;
  const answer = (cards: LearnCard[], typed: string) =>
    submit({ ...startLearn(cards), stages: cards.map(() => 2 as const), choices: [] }, cards, typed).result?.correct;

  it('each accepted answer is right, and so is the whole back', () => {
    const cards = cardsOf('Grass is [[green|verdant]].');
    for (const typed of ['green', 'Verdant', cards[0]!.back]) expect(answer(cards, typed), typed).toBe(true);
    for (const typed of ['blue', 'green verdant', 'or']) expect(answer(cards, typed), typed).toBe(false);
  });

  it('an accepted answer is never offered as a wrong choice', () => {
    const cards = [...cardsOf('Grass is [[green|verdant]].'), { front: 'Lush', back: 'verdant' }];
    expect(pickChoices(cards, 0).map((i) => cards[i]!.back)).not.toContain('verdant');
  });

  it('ordinary cards are checked as before, even with the same words on the back', () => {
    const cards = (viewOf(plan(deck(['Grass', 'green; or verdant'], ['Sky', 'blue']), 'learn').set, 'learn') as Extract<View, { mode: 'learn' }>).cards;
    expect(cards[0]).toEqual({ front: 'Grass', back: 'green; or verdant' });
    expect(answer(cards, 'green')).toBe(false);
  });

  it('a back the student changed is checked as written', () => {
    const p = plan(fillIn('Grass is [[green|verdant]].'), 'learn');
    const item = { ...(p.set.items[0] as TermItem), back: 'emerald' };
    const cards = (viewOf(withEdits(p.set, new Map([[item.id, item]])), 'learn') as Extract<View, { mode: 'learn' }>).cards;
    expect(answer(cards, 'emerald')).toBe(true);
    expect(answer(cards, 'green')).toBe(false);
  });
});

describe('the reasons a student reads', () => {
  const reasons = (source: Source, mode: ModeId) => { const p = plan(source, mode); return [...p.refused, ...p.defaulted].map((row) => row.reason); };

  it('a half-written question says what is missing', () => {
    const source = quizOf([{ text: 'No tick', choices: ['a', 'b'], right: [] }, { text: '', choices: ['a', 'b'] }]);
    for (const mode of ['cards', 'learn', 'fill-in'] as const) expect(reasons(source, mode)).toEqual(['No correct choice is ticked.', 'It has no question text.']);
  });

  it('a question made into a card names only what the card does not show', () => {
    const quiz = (explanation: string, choices: string[], right: number[]): Source => {
      const source = quizOf([{ text: 'Pick', choices, right }]) as Extract<Source, { tool: 'quiz' }>;
      source.quiz.questions[0]!.explanation = explanation;
      return source;
    };
    expect(reasons(quiz('Why.', ['a', 'b'], [0]), 'cards')).toEqual(['The wrong choices and explanations are kept, but a card does not show them.']);
    expect(reasons(quiz('', ['a', 'b'], [0]), 'cards')).toEqual(['The wrong choices are kept, but a card does not show them.']);
    expect(reasons(quiz('Why.', ['a', 'b'], [0, 1]), 'cards')).toEqual(['The explanations are kept, but a card does not show them.']);
    expect(reasons(quiz('', ['a', 'b'], [0, 1]), 'cards')).toEqual(['The correct choices became the back.']);
  });

  it('a sort says cards were grouped only when they were', () => {
    expect(new Set(reasons(SOURCES.fruit!, 'organizer'))).toEqual(new Set(['Cards with the same answer became one group.']));
    expect(new Set(reasons(SOURCES.capitals!, 'organizer'))).toEqual(new Set(['Each answer became a group.']));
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

describe('changes kept while the builder is open', () => {
  const edit = (p: Plan, at: number, change: (item: Obj) => void, kept = newKept()) => {
    const row = p.review[at]!;
    const now = structuredClone(row.item) as Obj;
    change(now);
    keepEdit(kept, row, now as StudyItem);
    return kept;
  };

  it('come back when the switcher opens again on the same set', () => {
    const kept = edit(plan(SOURCES.capitals!, 'quiz'), 0, (item) => { item.stem = 'Capital of France'; });
    const { edits, lost } = resolveKept(plan(SOURCES.capitals!, 'quiz'), kept);
    expect([...edits.values()].map((item) => (item as McqItem).stem)).toEqual(['Capital of France']);
    expect(lost).toBe(0);
  });

  it('are left out, and counted, when their own card changed since', () => {
    const kept = edit(plan(SOURCES.capitals!, 'fill-in'), 0, (item) => { item.text = 'Capital of France: [[Paris]]'; });
    const changed = deck(['Spain', 'Madrid'], ...capitals.slice(1));
    expect(resolveKept(plan(changed, 'fill-in'), kept)).toEqual({ edits: new Map(), lost: 1, unfit: 0 });
    // Another card changing does not touch it.
    const other = resolveKept(plan(deck(...capitals.slice(0, 3), ['Chad', 'Ndjamena']), 'fill-in'), kept);
    expect([other.edits.size, other.lost]).toEqual([1, 0]);
  });

  it('a question keeps its new words but never an old wrong choice that is right now', () => {
    const kept = edit(plan(SOURCES.capitals!, 'quiz'), 0, (item) => { item.stem = 'Capital of France'; });
    const bigger = deck(...capitals, ['France', 'Lyon'], ['Chad', 'Ndjamena'], ['Spain', 'Madrid'], ['Italy', 'Rome']);
    const fresh = plan(bigger, 'quiz');
    const { edits } = resolveKept(fresh, kept);
    const item = [...edits.values()][0] as McqItem;
    expect(item.stem).toBe('Capital of France');
    expect(item.choices).toEqual((fresh.review[0]!.item as McqItem).choices);
  });

  it('a new wording for a wrong choice that is no longer in the question is counted as left out', () => {
    const before = plan(deck(...capitals, ['Chad', 'Ndjamena']), 'quiz');
    const first = before.review[0]!.item as McqItem;
    const at = first.choices.findIndex((choice) => choice.id !== first.answer[0]);
    const gone = first.choices[at]!.text;
    const kept = edit(before, 0, (item) => { item.choices[at].text = 'Atlantis'; });
    const after = plan(deck(...[...capitals, ['Chad', 'Ndjamena'] as [string, string]].map(([front, back]): [string, string] => [front, back === gone ? 'Elsewhere' : back])), 'quiz');
    expect(resolveKept(after, kept)).toEqual({ edits: new Map(), lost: 1, unfit: 0 });
  });

  it('opening an edit and changing nothing is not a change', () => {
    const before = plan(SOURCES.capitals!, 'fill-in');
    const kept = edit(before, 0, () => {});
    expect(kept.edits.size).toBe(0);
    // Putting the words back as they were takes the change away again.
    edit(before, 0, (item) => { item.text = 'Capital: [[Paris]]'; }, kept);
    edit(before, 0, () => {}, kept);
    expect(resolveKept(plan(deck(['Spain', 'Madrid'], ...capitals.slice(1)), 'fill-in'), kept)).toEqual({ edits: new Map(), lost: 0, unfit: 0 });
  });

  it('are named once when they no longer fit: after that only the ones that fit are kept', () => {
    const before = plan(SOURCES.capitals!, 'fill-in');
    const kept = edit(before, 0, (item) => { item.text = 'Capital of France: [[Paris]]'; });
    edit(before, 1, (item) => { item.text = 'Capital of Japan: [[Tokyo]]'; }, kept);
    const after = plan(deck(['Spain', 'Madrid'], ...capitals.slice(1)), 'fill-in');
    expect(resolveKept(after, kept).lost).toBe(1);
    forgetStale(after, kept);
    const again = resolveKept(after, kept);
    expect([again.edits.size, again.lost]).toEqual([1, 0]);
  });

  it('one that only this tool cannot use is kept for the others, and is not blamed on the set', () => {
    const cards = plan(SOURCES.lines!, 'cards');
    const kept = edit(cards, 0, (item) => { item.back = '...'; });
    const learn = plan(SOURCES.lines!, 'learn');
    expect(resolveKept(learn, kept)).toEqual({ edits: new Map(), lost: 0, unfit: 1 });
    forgetStale(learn, kept);
    const again = resolveKept(cards, kept);
    expect([...again.edits.values()].map((item) => (item as TermItem).back)).toEqual(['...']);
    expect([again.lost, again.unfit]).toEqual([0, 0]);
  });

  it('a new wording for a wrong choice comes back with the choice, and its loss is named once', () => {
    const cards: Array<[string, string]> = [...capitals, ['Chad', 'Ndjamena']];
    const before = plan(deck(...cards), 'quiz');
    const first = before.review[0]!.item as McqItem;
    const at = first.choices.findIndex((choice) => choice.id !== first.answer[0]);
    const gone = first.choices[at]!.text;
    const kept = edit(before, 0, (item) => { item.choices[at].text = 'Atlantis'; });
    const after = plan(deck(...cards.map(([front, back]): [string, string] => [front, back === gone ? 'Elsewhere' : back])), 'quiz');
    expect(resolveKept(after, kept).lost).toBe(1);
    forgetStale(after, kept);
    expect(resolveKept(after, kept).lost).toBe(0);
    expect(resolveKept(before, kept).edits.size).toBe(1);
  });

  it('a card that is gone takes its change with it, without a word', () => {
    const kept = edit(plan(SOURCES.capitals!, 'fill-in'), 3, (item) => { item.text = 'Kenya: [[Nairobi]]!'; });
    expect(resolveKept(plan(deck(...capitals.slice(0, 3)), 'fill-in'), kept)).toEqual({ edits: new Map(), lost: 0, unfit: 0 });
  });
});
