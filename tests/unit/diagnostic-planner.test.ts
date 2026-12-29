import { describe, expect, it } from 'vitest';
import { planDiagnostic, planRemediation, recordPracticeAnswer, type PlannerItem, type PracticeEvent } from '../../src/islands/adaptive-learning/diagnostic-planner';
import { emptyProgress, recordModuleAnswer, type ModuleProgress } from '../../src/islands/adaptive-learning/module-path';
import { earnedLevel } from '../../src/islands/adaptive';

const clock = { day: '2028-01-01', now: Date.UTC(2028, 0, 1) };
const objectives = ['sample-a', 'sample-b'].map(id => ({ id, concepts: ['sample-shared'], anchors: [`${id}-reading`, `${id}-video`] }));
const [a, b] = objectives.map(o => o.id) as [string, string];
const item = (lo: string, key: string, activity: PlannerItem['activity'], bloom: PlannerItem['bloom'], level: PlannerItem['level'] = 1): PlannerItem => ({
  id: `${lo}-${key}`, lo, bloom, level, activity, anchor: `${lo}-video`,
});
const diag = (lo: string, level: 2 | 3, bloom: PlannerItem['bloom'] = level === 2 ? 'understand' : 'apply') => item(lo, `diag-${level}`, 'diagnostic', bloom, level);
const answer = (questionId: string, right: boolean) => ({ questionId, right, clock });
const bank = [a, b].flatMap(lo => [diag(lo, 2), diag(lo, 3), item(lo, 'recognize', 'matching', 'remember'), item(lo, 'recall', 'fill-in', 'understand'), item(lo, 'apply', 'learning-question', 'apply')]);
const before = emptyProgress();
const practice = (progress: ModuleProgress, events: PracticeEvent[], sessionIds: string[] = [], items = bank) => planRemediation(objectives, items, progress, events, sessionIds, clock, () => 0);

it('covers distinct objectives sharing a concept before the optional harder round; credits each accepted answer once at its authored tier', () => {
  const start = planDiagnostic(objectives, bank, before, [], 0);
  expect(start).toMatchObject({ item: { id: `${a}-diag-2` }, reason: 'Check your starting point for this objective.' });
  const answers = [answer(`${a}-diag-3`, true), answer(`${a}-diag-2`, true), answer(`${a}-diag-2`, true)];
  expect(planDiagnostic(objectives, bank, before, answers, 0).item?.id).toBe(`${b}-diag-2`);
  answers.push(answer(`${b}-diag-2`, false));
  expect(planDiagnostic(objectives, bank, before, answers, 0).item?.id).toBe(`${a}-diag-3`);
  answers.push(answer(`${a}-diag-3`, true));
  const final = planDiagnostic(objectives, bank, before, answers, 0);
  expect(final.complete && final.progress.diagnosed).toBe(true);
  expect(final.accepted).toHaveLength(3);
  expect(final.progress.concepts.get(a)?.apply?.recent[0]).toMatchObject({ weight: 1, source: 'diagnostic', fresh: true });
  expect(final.progress.concepts.get(b)?.understand?.wrong).toBe(1);
  expect(final.progress.concepts.has('sample-shared')).toBe(false);
  expect(before.concepts.size).toBe(0);
});

it('identifies missing opening coverage separately from an unavailable optional follow-up; never borrows an exam item', () => {
  const partial = [diag(a, 2, 'apply'), item(a, 'reserved', 'practice-exam', 'apply', 3), diag(b, 3), item(b, 'deeper', 'diagnostic', 'analyze', 2)];
  const answers = [answer(`${a}-diag-2`, true)];
  expect(planDiagnostic(objectives, partial, before, answers, 0)).toMatchObject({ complete: false, missingFirst: [b], missingFollowUp: [a], progress: { diagnosed: false } });
  const sparse = planDiagnostic([objectives[0]!], partial, before, answers, 0);
  expect(sparse).toMatchObject({ complete: true, item: undefined, missingFollowUp: [a] });
  expect(sparse.progress.concepts.get(a)?.apply?.right).toBe(1);
  expect(planDiagnostic([], [], before, [], 0).complete).toBe(false);
});

it('records a timeout as a miss and keeps the evidence adjustment for a cued response', () => {
  const answers = [{ ...answer(`${a}-diag-2`, true), timedOut: true }, { ...answer(`${b}-diag-2`, true), cued: true }];
  const plan = planDiagnostic(objectives, bank, before, answers, 0);
  expect(plan.item?.id).toBe(`${b}-diag-3`);
  expect(plan.progress.concepts.get(a)?.understand?.recent[0]).toMatchObject({ correct: false, timedOut: true });
  expect(plan.progress.concepts.get(b)?.understand?.recent[0]?.weight).toBe(0.5);
});

describe('objective remediation', () => {
  const miss = answer(`${a}-diag-2`, false);
  const progress = planDiagnostic(objectives, bank, before, [miss], 0).progress;
  const anchor = { lo: a, visitedAnchor: `${a}-video` };
  it('links the exact missed anchor, then asks for recognition, recall and application', () => {
    const otherVisit = { lo: b, visitedAnchor: `${b}-video` };
    expect(practice(progress, [miss, otherVisit])).toEqual({ kind: 'anchor', lo: a, anchor: `${a}-video`, reason: 'You missed this on the diagnostic.' });
    const events: PracticeEvent[] = [miss, anchor];
    for (const stage of ['recognize', 'recall', 'apply']) {
      expect(planRemediation([objectives[0]!], bank, progress, events, [], clock, () => 0)).toMatchObject({ kind: 'practice', item: { id: `${a}-${stage}` }, reason: expect.any(String) });
      events.push(answer(`${a}-${stage}`, true));
    }
  });
  it('routes a missed apply-first item to its anchor even when understand is still untested', () => {
    const items = [diag(a, 2, 'apply'), ...bank.filter(i => i.id !== `${a}-diag-2`)];
    const state = planDiagnostic(objectives, items, before, [miss], 0).progress;
    expect(practice(state, [miss], [], items)).toMatchObject({ kind: 'anchor', lo: a, anchor: `${a}-video` });
  });
  it('offers developing objectives recall and application, never recognition or deeper/exam material', () => {
    const p = planDiagnostic(objectives, bank, before, [answer(`${a}-diag-2`, true)], 0).progress;
    expect(practice(p, [])).toMatchObject({ item: { id: `${a}-recall` } });
    expect(planRemediation([objectives[0]!], bank, p, [answer(`${a}-recall`, true)], [], clock, () => 0)).toMatchObject({ item: { id: `${a}-apply` } });
    const invalid = [item(a, 'case', 'learning-question', 'analyze'), item(a, 'exam', 'practice-exam', 'apply')];
    expect(practice(p, [], [], invalid)).toMatchObject({ kind: 'unavailable', objectives: [a, b] });
  });
  it('caps sessions, interleaves objectives and ends an unfillable run explicitly', () => {
    expect(practice(progress, [miss, anchor], [`${a}-recall`, `${a}-apply`])).toMatchObject({ item: { lo: b } });
    expect(practice(progress, [miss, anchor], [`${a}-recall`, `${a}-apply`], bank.filter(i => i.lo === a))).toMatchObject({ kind: 'break' });
    expect(practice(progress, [miss], Array(20).fill(`${a}-recognize`))).toMatchObject({ kind: 'break' });
    expect(practice(progress, [miss], Array.from({ length: 19 }, (_, i) => `${i % 2 ? a : b}-recall`)).kind).not.toBe('break');
  });
  it('offers spaced review on the due day for sufficient objectives; no new item or exam readiness from exhausted content', () => {
    let p = before;
    for (const lo of [a, b]) for (const tier of ['understand', 'apply'] as const) for (let n = 0; n < 8; n++) {
      p = recordModuleAnswer(p, lo, tier, true, { itemId: n ? `${lo}-${tier}-${n}` : `${lo}-diag-${tier === 'understand' ? 2 : 3}`, clock });
    }
    expect(practice(p, []).kind).toBe('ready');
    const dueDay = { now: clock.now + 86_400_000, day: '2028-01-02' };
    expect(planRemediation(objectives, bank, p, [], [], dueDay, () => 0)).toMatchObject({ kind: 'ready', optionalReview: { kind: 'practice', reason: 'Due for spaced review.', item: { id: `${a}-diag-2` } } });
    expect(practice(before, [], [], []).kind).toBe('unavailable');
  });
  it('carries earned difficulty across activities, raises it after two at level, and lowers it after a miss', () => {
    const extras = [item(a, 'a2', 'fill-in', 'understand', 2), item(a, 'a3', 'fill-in', 'understand', 3)];
    const successes = [answer(`${a}-recognize`, true), answer(`${a}-apply`, true)];
    expect(planRemediation([objectives[0]!], [...bank, ...extras], before, successes, [], clock, () => 0)).toMatchObject({ item: { level: 2 } });
    expect(planRemediation([objectives[0]!], [...bank, ...extras], before, [...successes, answer(`${a}-a2`, false), { lo: a, visitedAnchor: extras[0]!.anchor }], [], clock, () => 0)).toMatchObject({ item: { level: 1 } });
    const difficultyHistory = (levels: (1 | 2 | 3)[], right: boolean) => levels.map((level, i) => ({
      question: { id: `sample-${i}`, level, concept: a }, attempt: answer(`sample-${i}`, right),
    }));
    expect(earnedLevel([])).toBe(1);
    expect(earnedLevel(difficultyHistory([1, 1, 1], false))).toBe(1);
    expect(earnedLevel(difficultyHistory([1, 1, 2, 2, 3, 3], true))).toBe(3);
  });
});

it('uses an understand learning question for recall when no fill-in or label is available', () => {
  const question = item(a, 'only', 'learning-question', 'understand');
  const action = practice(before, [], [], [question]);
  expect(action).toMatchObject({ kind: 'practice', purpose: 'practice', item: question });
  if (action.kind !== 'practice') throw new Error('Expected recall');
  const result = recordPracticeAnswer(before, action, true, clock);
  expect(result.concepts.get(a)?.understand?.seen).toEqual([question.id]);
});

it('lets a learner revisit a familiar lower-tier example for a harder gap without adding independent evidence', () => {
  const missed = diag(a, 3);
  let p = before;
  for (let i = 0; i < 8; i++) p = recordModuleAnswer(p, a, 'remember', true, { itemId: `sample-old-${i}`, clock });
  p = recordModuleAnswer(p, a, 'apply', false, { itemId: missed.id, clock, source: 'diagnostic' });
  const history = [answer(missed.id, false), { lo: a, visitedAnchor: missed.anchor }];
  const action = practice(p, history);
  expect(action).toMatchObject({ kind: 'practice', purpose: 'scaffold', item: { id: `${a}-recognize` } });
  if (action.kind !== 'practice') throw new Error('Expected a supporting example');
  const after = recordPracticeAnswer(p, action, true, clock);
  expect(after.concepts).toBe(p.concepts);
  expect(recordPracticeAnswer(after, action, true, clock)).toBe(after);
});

it('always finishes the finite diagnostic path in at most two questions per objective across seeds and response patterns', () => {
  const alternate = bank.concat([a,b].flatMap(lo => [2,3].map(level => ({ ...diag(lo, level as 2 | 3), id: `${lo}-alternate-${level}` }))));
  for (let seed = 0; seed < 8; seed++) for (let mask = 0; mask < 16; mask++) {
    const answers = [] as ReturnType<typeof answer>[];
    let plan = planDiagnostic(objectives, alternate, before, answers, seed);
    for (let i = 0; i < 4 && plan.item; i++) {
      expect(answers.some(attempt => attempt.questionId === plan.item!.id)).toBe(false);
      answers.push(answer(plan.item.id, Boolean(mask & (1 << i))));
      plan = planDiagnostic(objectives, alternate, before, answers, seed);
    }
    expect(plan.complete).toBe(true);
    expect(plan.accepted.length).toBeGreaterThanOrEqual(2);
  }
});

it('keeps a sufficient remember-tier flashcard in spaced review alongside gate-tier work', () => {
  const card = item(a, 'old', 'flashcard', 'remember');
  let p = before;
  for (let i = 0; i < 8; i++) p = recordModuleAnswer(p, a, 'remember', true, { itemId: i ? `sample-learned-${i}` : card.id, clock });
  const tomorrow = { now: clock.now + 86_400_000, day: '2028-01-02' };
  expect(planRemediation(objectives, [card, ...bank], p, [], [], tomorrow, () => 0)).toMatchObject({
    kind: 'practice', purpose: 'spaced review', item: { id: card.id },
  });
});


it.each([false, true])('serves all three eligible objectives with cued answers, resetting the adaptive session each day: %s', newDay => {
  const ids = [a, b, 'sample-c'];
  const targets = ids.map(id => ({ id, anchors: [`${id}-video`] }));
  const questions = ids.flatMap(lo => [item(lo, 'recognition', 'matching', 'remember'), ...Array.from({ length: 6 }, (_, n) => item(lo, `practice-${n}`, 'learning-question', 'understand'))]);
  const history: PracticeEvent[] = [];
  const session: string[] = [];
  const served: string[] = [];
  let p = before;
  for (let step = 0; step < 6; step++) {
    const now = { now: clock.now + (newDay ? step * 86_400_000 : step), day: newDay ? `2028-01-0${step + 1}` : clock.day };
    const next = () => planRemediation(targets, questions, p, history, newDay ? [] : session, now, () => 0);
    let action = next();
    if (action.kind === 'anchor') {
      history.push({ lo: action.lo, visitedAnchor: action.anchor });
      action = next();
    }
    if (action.kind !== 'practice') throw new Error(`Expected an available learning question at step ${step}, received ${JSON.stringify(action)}`);
    p = recordPracticeAnswer(p, action, true, now, { cued: true });
    history.push(answer(action.item.id, true));
    session.push(action.item.id);
    served.push(action.item.lo);
  }
  expect(served).toEqual([...ids, ...ids]);
});


it('deduplicates per-item submissions without confusing same-day and backwards-clock answers with replays', () => {
  const card = item(a, 'recall', 'fill-in', 'understand');
  const action = { kind: 'practice', item: card, purpose: 'spaced review', reason: 'Due for spaced review.', sequence: 1 } as const;
  const tomorrow = { now: clock.now + 86_400_000, day: '2028-01-02' };
  const first = recordPracticeAnswer(before, action, true, clock);
  const second = { ...action, sequence: 2 };
  const missed = recordPracticeAnswer(first, second, false, tomorrow);
  const memory = missed.concepts.get(a)?.understand?.cards[card.id];
  expect(memory?.halfLifeDays).toBe(1.5);
  expect(recordPracticeAnswer(missed, second, false, tomorrow)).toBe(missed);
  expect(recordPracticeAnswer(missed, action, true, clock)).toBe(missed);
  const back = recordPracticeAnswer(missed, { ...action, sequence: 3 }, true, clock);
  expect(back.concepts.get(a)?.understand?.right).toBe(2);
  expect(back.concepts.get(a)?.understand?.cards[card.id]).toEqual(memory);
  const later = recordPracticeAnswer(back, { ...action, sequence: 4 }, false, tomorrow);
  expect(later.concepts.get(a)?.understand?.wrong).toBe(2);
  expect(later.concepts.get(a)?.understand?.cards[card.id]?.halfLifeDays).toBe(1);
  const other = recordPracticeAnswer(later, { ...action, item: { ...card, id: 'sample-other' } }, true, tomorrow);
  expect(other.concepts.get(a)?.understand?.seen).toContain('sample-other');
  expect(other.practiceReceipts?.size).toBe(2);
});

it('tries each due card once per session so cued reviews leave a turn for new material', () => {
  const labels = ['sample-one', 'sample-two', 'sample-three'].map(lo => item(lo, 'label', 'label-it', 'understand'));
  const fresh = item('sample-four', 'new', 'learning-question', 'understand');
  const pool = [...labels, fresh];
  const targets = pool.map(question => ({ id: question.lo, anchors: [question.anchor] }));
  let progress = emptyProgress();
  // Each label belongs to a previously demonstrated objective. Only these three old labels are in today's bank.
  for (const label of labels) {
    for (let n = 0; n < 8; n++) progress = recordModuleAnswer(progress, label.lo, label.bloom, true, {
      itemId: n ? label.id + '-' + n : label.id, clock,
    });
  }
  const today = { day: '2028-01-15', now: clock.now + 14 * 86_400_000 };
  const session: string[] = [];
  const events: PracticeEvent[] = [];
  const next = (ids: string[]) => planRemediation(targets, pool, progress, events, ids, today, () => 0);
  for (let n = 0; n < labels.length; n++) {
    const action = next(session);
    if (action.kind !== 'practice') throw new Error('Expected an overdue label.');
    expect(action.purpose).toBe('spaced review');
    expect(session).not.toContain(action.item.id);
    progress = recordPracticeAnswer(progress, action, true, today, { cued: true });
    session.push(action.item.id);
    events.push({ questionId: action.item.id, right: true });
  }
  expect(new Set(session)).toEqual(new Set(labels.map(label => label.id)));
  expect(next(session)).toMatchObject({ kind: 'practice', purpose: 'practice', item: { id: fresh.id } });
  expect(next([])).toMatchObject({ kind: 'practice', purpose: 'spaced review', item: { activity: 'label-it' } });
});

it.each([true, false])('does not recycle a due label as a scaffold after a later miss in the same session (cued: %s)', cued => {
  const label = item(a, 'label', 'label-it', 'understand');
  const matching = item(a, 'recognize', 'matching', 'remember');
  const application = item(a, 'apply', 'learning-question', 'apply');
  const other = item(b, 'other', 'learning-question', 'apply');
  const pool = [label, matching, application, other];
  let progress = before;
  for (let n = 0; n < 8; n++) progress = recordModuleAnswer(progress, a, 'understand', true, {
    itemId: n ? `sample-learned-${n}` : label.id, clock,
  });
  const today = { day: '2028-01-15', now: clock.now + 14 * 86_400_000 };
  const first = planRemediation([objectives[0]!], pool, progress, [], [], today, () => 0);
  if (first.kind !== 'practice') throw new Error('Expected the overdue label.');
  expect(first).toMatchObject({ item: label, purpose: 'spaced review' });
  progress = recordPracticeAnswer(progress, first, true, today, { cued });
  progress = recordModuleAnswer(progress, a, 'apply', false, { itemId: application.id, clock: today });
  // Complete B in this session, leaving A as the only objective needing a scaffold.
  for (const tier of ['understand', 'apply'] as const) for (let n = 0; n < 8; n++) {
    progress = recordModuleAnswer(progress, b, tier, true, {
      itemId: tier === 'apply' && !n ? other.id : `sample-b-${tier}-${n}`, clock: today,
    });
  }
  const events = [answer(label.id, true), answer(application.id, false), { lo: a, visitedAnchor: application.anchor }, answer(other.id, true), answer(matching.id, true)];
  const session = [label.id, application.id, other.id, matching.id];
  expect(planRemediation(objectives, pool, progress, events, session, today, () => 0))
    .toMatchObject({ kind: 'unavailable', objectives: [a] });
});

it('returns to the missed follow-up anchor even when the objective remains developing', () => {
  const follow = { ...diag(a, 3, 'understand'), anchor: a + '-reading' };
  const pool = [diag(a, 2), follow, item(a, 'fill', 'fill-in', 'understand')];
  const answers = [answer(pool[0]!.id, true), answer(follow.id, false)];
  const state = planDiagnostic([objectives[0]!], pool, before, answers, 0).progress;
  const next = (events: PracticeEvent[]) => planRemediation([objectives[0]!], pool, state, events, [], clock, () => 0);
  expect(next(answers)).toMatchObject({ kind: 'anchor', anchor: follow.anchor });
  expect(next([...answers, { lo: a, visitedAnchor: follow.anchor }])).toMatchObject({ kind: 'practice' });
});

it('schedules a previously answered developing item once due even without fresh material', () => {
  const card = item(a, 'fill', 'fill-in', 'understand');
  const state = recordModuleAnswer(before, a, 'understand', true, { itemId: card.id, clock });
  const later = { day: '2028-02-01', now: Date.UTC(2028, 1, 1) };
  expect(planRemediation([objectives[0]!], [card], state, [], [], later, () => 0))
    .toMatchObject({ kind: 'practice', purpose: 'spaced review', item: card });
});

it('shares turns between fresh practice and an overdue developing card when both are available', () => {
  const due = item(a, 'old', 'fill-in', 'understand');
  const options = [item(a, 'match', 'matching', 'remember'), item(a, 'recall', 'fill-in', 'understand'), item(a, 'apply', 'learning-question', 'apply')];
  const state = recordModuleAnswer(before, a, 'understand', true, { itemId: due.id, clock });
  const today = { day: '2028-01-03', now: Date.UTC(2028, 0, 3) };
  const next = (session: string[]) => planRemediation([objectives[0]!], [due, ...options], state,
    [answer(due.id, true), { lo: a, visitedAnchor: objectives[0]!.anchors[0]! }], session, today, () => 0);
  const first = next([]);
  expect(first).toMatchObject({ kind: 'practice', purpose: 'practice' });
  if (first.kind !== 'practice') throw new Error('Expected fresh practice');
  expect(options).toContainEqual(first.item);
  expect(next([first.item.id])).toMatchObject({ kind: 'practice', item: due, purpose: 'spaced review' });
});

it('alternates fresh and overdue work for each of two interleaved objectives', () => {
  const due = objectives.map(lo => item(lo.id, 'old', 'fill-in', 'understand'));
  const pool = [...due, ...objectives.flatMap(lo => [
    item(lo.id, 'match', 'matching', 'remember'), item(lo.id, 'fill', 'fill-in', 'understand'),
    item(lo.id, 'apply', 'learning-question', 'apply'),
  ])];
  let state = before;
  const history: PracticeEvent[] = [];
  for (const card of due) {
    state = recordModuleAnswer(state, card.lo, card.bloom, true, { itemId: card.id, clock });
    history.push(answer(card.id, true), { lo: card.lo, visitedAnchor: card.lo + '-reading' });
  }
  const today = { day: '2028-01-03', now: Date.UTC(2028, 0, 3) };
  const session: string[] = [];
  for (const [lo, purpose] of [[a, 'practice'], [b, 'practice'], [a, 'spaced review'], [b, 'spaced review']]) {
    const action = planRemediation(objectives, pool, state, history, session, today, () => 0);
    expect(action).toMatchObject({ kind: 'practice', item: { lo }, purpose });
    if (action.kind !== 'practice') throw new Error('Expected an eligible item');
    state = recordPracticeAnswer(state, action, true, today);
    history.push(answer(action.item.id, true));
    session.push(action.item.id);
  }
});
