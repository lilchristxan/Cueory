import { describe, expect, it } from 'vitest';
import {
  availability, buildPlan, eventsFor, groupResults, historyFrom, learnNote, MAX_TOPICS, PER_LEVEL, scorePlan, topicVerdict,
  type PretestItem, type PretestTopic,
} from '../../src/islands/adaptive-learning/level-pretest';
import { answeredCount, newSeed, nextQuestion, restoreSitting, savedSeed, toDraft } from '../../src/islands/adaptive-learning/level-pretest-run';
import { parseResume, saveResume, readResume, RESUME_STORAGE_KEY } from '../../src/scripts/resume';
import { emptyAdaptive, parseAdaptive } from '../../src/scripts/adaptivestore';
import { lessonMastery, unitMasteryPercent } from '../../src/scripts/unitmastery';
import { pretestNote } from '../../src/lessons/pretest-pool';

const topic = (id: string): PretestTopic => ({ id, title: `Topic ${id}`, href: `/t/${id}` });
const item = (t: string, level: 'understand' | 'apply' | 'remember', n: number, lesson = `${t}-l${n % 2}`): PretestItem =>
  ({ id: `${t}-${level}-${n}`, topic: t, lesson, level, options: 4 });
const fullTopic = (t: string, per = 4): PretestItem[] =>
  (['understand', 'apply'] as const).flatMap((level) => Array.from({ length: per }, (_, n) => item(t, level, n)));
const topics = ['a', 'b', 'c'].map(topic);
const pool = ['a', 'b', 'c'].flatMap((t) => fullTopic(t));
const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };

describe('availability: too few items', () => {
  it('needs two topics with two questions at both levels', () => {
    expect(availability(topics, pool)).toMatchObject({ available: true, questions: 12 });
    expect(availability(topics, fullTopic('a')).available).toBe(false);
    expect(availability(topics, [])).toMatchObject({ available: false, questions: 0 });
    const oneLevel = [...fullTopic('a'), ...['b'].flatMap((t) => Array.from({ length: 5 }, (_, n) => item(t, 'understand', n)))];
    expect(availability(topics, oneLevel).available).toBe(false);
    expect(availability(topics, [...fullTopic('a'), ...fullTopic('b', PER_LEVEL - 1)]).available).toBe(false);
  });
  it('ignores remember-level and repeated ids', () => {
    const extra = [...pool, item('a', 'remember', 9), pool[0]!];
    expect(buildPlan(topics, extra, 's1').questions).toHaveLength(12);
  });
  it('a real unit has no pool today and says so', () => {
    expect(pretestNote({ id: 'M00', title: 'x', topics: [{ id: 't', title: 't', lessons: [] }] })).toMatchObject({ available: false });
  });
});

describe('sampling', () => {
  it('asks two per topic per level, is repeatable and varies by seed', () => {
    const plan = buildPlan(topics, pool, 'sA');
    expect(plan.questions).toHaveLength(12);
    for (const t of ['a', 'b', 'c']) for (const level of ['understand', 'apply']) {
      expect(plan.questions.filter((q) => q.topic === t && q.level === level)).toHaveLength(PER_LEVEL);
    }
    expect(buildPlan(topics, pool, 'sA')).toEqual(plan);
    expect(buildPlan(topics, pool, 'sB').questions.map((q) => q.id)).not.toEqual(plan.questions.map((q) => q.id));
    expect(new Set(plan.questions.map((q) => q.id)).size).toBe(12);
  });
  it('spreads over lessons and prefers unanswered items', () => {
    const plan = buildPlan(topics, pool, 'sA');
    for (const t of ['a', 'b']) for (const level of ['understand', 'apply']) {
      expect(new Set(plan.questions.filter((q) => q.topic === t && q.level === level).map((q) => q.lesson)).size).toBe(2);
    }
    const answered = new Set(pool.filter((q) => q.topic === 'a' && q.level === 'apply').slice(0, 2).map((q) => q.id));
    const again = buildPlan(topics, pool, 'sA', { answeredItems: answered, pretestAnswers: new Map() });
    expect(again.questions.filter((q) => answered.has(q.id))).toHaveLength(0);
  });
  it('reuses answered items only when nothing unseen is left', () => {
    const answered = new Set(pool.map((q) => q.id));
    expect(buildPlan(topics, pool, 'sA', { answeredItems: answered, pretestAnswers: new Map() }).questions).toHaveLength(12);
  });
  it('caps a sitting and puts topics not yet tested first', () => {
    const many = Array.from({ length: 8 }, (_, i) => topic(`t${i}`));
    const items = many.flatMap((t) => fullTopic(t.id));
    const plan = buildPlan(many, items, 'sA');
    expect(plan.tested).toHaveLength(MAX_TOPICS);
    expect(plan.questions).toHaveLength(MAX_TOPICS * 4);
    expect(plan.untested).toEqual(['t6', 't7']);
    const next = buildPlan(many, items, 'sA', { answeredItems: new Set(), pretestAnswers: new Map(plan.tested.map((id) => [id, 4])) });
    expect(next.tested).toContain('t6');
    expect(next.tested).toContain('t7');
    expect(availability(many, items).questions).toBe(24);
  });
});

describe('scoring and results grouping', () => {
  const plan = buildPlan(topics, pool, 'sA');
  const allRight = Object.fromEntries(plan.questions.map((q) => [q.id, true]));
  it('one lucky answer is never enough: solid needs every question right at both levels', () => {
    expect(topicVerdict([{ level: 'understand', asked: 1, right: 1 }, { level: 'apply', asked: 1, right: 1 }])).toBe('learn');
    expect(topicVerdict([{ level: 'understand', asked: 2, right: 2 }])).toBe('learn');
    expect(topicVerdict([{ level: 'understand', asked: 2, right: 2 }, { level: 'apply', asked: 2, right: 2 }])).toBe('solid');
    expect(topicVerdict([{ level: 'understand', asked: 2, right: 2 }, { level: 'apply', asked: 2, right: 1 }])).toBe('learn');
    expect(topicVerdict([])).toBe('untested');
  });
  it('groups solid, learn and untested and finds the first gap in unit order', () => {
    const missOne = { ...allRight, [plan.questions.find((q) => q.topic === 'b' && q.level === 'apply')!.id]: false };
    const groups = groupResults(scorePlan([...topics, topic('z')], plan, missOne));
    expect(groups.solid.map((r) => r.topic)).toEqual(['a', 'c']);
    expect(groups.learn.map((r) => r.topic)).toEqual(['b']);
    expect(groups.untested.map((r) => r.topic)).toEqual(['z']);
    expect(groups.firstGap?.topic).toBe('b');
    expect(learnNote(groups.learn[0]!)).toBe('Needs work on using the ideas.');
    expect(groupResults(scorePlan(topics, plan, allRight)).firstGap).toBeUndefined();
  });
  it('unanswered questions are not counted as asked', () => {
    const partial = scorePlan(topics, plan, {});
    expect(partial.every((r) => r.verdict === 'untested')).toBe(true);
  });
});

describe('evidence mapping onto the existing engine', () => {
  const plan = buildPlan(topics, pool, 'sA');
  const clock = { now: Date.UTC(2026, 11, 3, 12), day: '2026-12-03' };
  it('writes one valid adaptive event per answer, in order', () => {
    const correct = Object.fromEntries(plan.questions.map((q) => [q.id, true]));
    const events = eventsFor(plan, correct, clock, 'med-surg', 'm00');
    expect(events).toHaveLength(12);
    expect(events.every((e) => e.activity === 'pretest' && e.technique === 'learning questions')).toBe(true);
    expect(events.map((e) => e.at)).toEqual([...events.map((e) => e.at)].sort((x, y) => x - y));
    expect(parseAdaptive(JSON.stringify({ version: 1, events })).events).toHaveLength(12);
  });
  it('a perfect pre-test is only a start: levels are developing, the unit bar does not move on its own', () => {
    const correct = Object.fromEntries(plan.questions.map((q) => [q.id, true]));
    const record = { ...emptyAdaptive(), events: eventsFor(plan, correct, clock, 'med-surg', 'm00') };
    const lessons = [...new Set(plan.questions.map((q) => q.lesson))];
    expect(unitMasteryPercent(lessons, record, clock)).toBe(0);
    expect(lessonMastery(lessons[0]!, record, clock)).toBe(0);
  });
  it('six right answers at a level reach sufficient; the pre-test counts toward them', async () => {
    const { emptyProgress, recordModuleAnswer, levelStatus } = await import('../../src/islands/adaptive-learning/module-path');
    let withTest = emptyProgress();
    for (const n of [0, 1]) withTest = recordModuleAnswer(withTest, 'c', 'understand', true, { itemId: `p${n}`, source: 'diagnostic', technique: 'learning questions' });
    for (const n of [2, 3, 4, 5]) withTest = recordModuleAnswer(withTest, 'c', 'understand', true, { itemId: `p${n}`, technique: 'learning questions' });
    expect(levelStatus(withTest.concepts.get('c')?.understand)).toBe('sufficient');
    let two = emptyProgress();
    for (const n of [0, 1]) two = recordModuleAnswer(two, 'c', 'understand', true, { itemId: `p${n}`, source: 'diagnostic', technique: 'learning questions' });
    expect(levelStatus(two.concepts.get('c')?.understand)).toBe('developing');
  });
  it('history lists answered items and per-topic pre-test counts for one course only', () => {
    const correct = Object.fromEntries(plan.questions.map((q) => [q.id, false]));
    const events = [...eventsFor(plan, correct, clock, 'med-surg', 'm00'), ...eventsFor(plan, correct, clock, 'other', 'm00')];
    const h = historyFrom(events, 'med-surg', (lesson) => lesson.split('-')[0]);
    expect(h.answeredItems.size).toBe(12);
    expect(h.pretestAnswers.get('a')).toBe(4);
  });
});

describe('stop and resume', () => {
  const plan = buildPlan(topics, pool, newSeed(1_800_000_000_000, 0.5));
  const count = () => 4;
  it('round-trips through the resume record and carries only choice numbers', () => {
    const answers = { [plan.questions[0]!.id]: 2, [plan.questions[1]!.id]: 0 };
    const s = store();
    expect(saveResume(s, toDraft('m00', '/preview/pre-test', plan, answers, 'working'), 1_800_000_000_000)).toBe(true);
    const snap = readResume(s, 1_800_000_100_000)!;
    expect(savedSeed(snap, 'm00', '/preview/pre-test')).toBe(plan.seed);
    expect(savedSeed(snap, 'm01', '/preview/pre-test')).toBeUndefined();
    expect(snap).toMatchObject({ tool: 'pretest', itemIndex: 2, totalItems: 12, phase: 'working' });
    expect(restoreSitting(snap, plan, count)).toEqual({ answers, phase: 'working' });
    expect(nextQuestion(plan, answers)?.id).toBe(plan.questions[2]!.id);
    expect(answeredCount(plan, answers)).toBe(2);
    expect(s.getItem(RESUME_STORAGE_KEY)).not.toMatch(/prompt|correct|rationale/);
  });
  it('refuses a saved sitting that no longer fits', () => {
    const answers = { [plan.questions[0]!.id]: 1 };
    const raw = JSON.stringify({ ...toDraft('m00', '/preview/pre-test', plan, answers, 'working'), version: 1, savedAt: 5 });
    const snap = parseResume(raw, 6)!;
    expect(restoreSitting(snap, plan, () => 1)).toBeUndefined();
    expect(restoreSitting({ ...snap, step: 'other' }, plan, count)).toBeUndefined();
    expect(restoreSitting({ ...snap, answers: { nope: 1 } }, plan, count)).toBeUndefined();
    expect(restoreSitting({ ...snap, totalItems: 5 }, plan, count)).toBeUndefined();
  });
  it('a finished sitting resumes at its results', () => {
    const answers = Object.fromEntries(plan.questions.map((q) => [q.id, 1]));
    const draft = toDraft('m00', '/preview/pre-test', plan, answers, 'results');
    expect(draft.phase).toBe('results');
    const snap = parseResume(JSON.stringify({ ...draft, version: 1, savedAt: 5 }), 6)!;
    expect(restoreSitting(snap, plan, count)?.phase).toBe('results');
  });
});
