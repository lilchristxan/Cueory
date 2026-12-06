import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sampleModuleSchema } from '../../src/islands/adaptive-learning/module-path-preview-schema';
import { buildWalkthrough } from '../../src/islands/adaptive-learning/module-path-walkthrough';
import { initialState, step, view, type PreviewAction, type PreviewState } from '../../src/islands/adaptive-learning/module-path-preview';

const module = sampleModuleSchema.parse(JSON.parse(readFileSync('src/samples/preview/picnic-module.json', 'utf8')));

/** Plays the sample, answering every item with `correct`, until the stage changes away from `until` or steps run out. */
function play(state: PreviewState, correct: boolean, until: (s: PreviewState) => boolean): PreviewState {
  let current = state;
  for (let i = 0; i < 200 && !until(current); i++) {
    const v = view(module, current);
    const action: PreviewAction = v.item ? { type: "answer", right: correct } : v.actions.watched ? { type: 'watched' } : { type: 'read' };
    current = step(module, current, action);
  }
  return current;
}
const stageIs = (stage: string) => (s: PreviewState) => view(module, s).stage === stage;

describe('sample module file', () => {
  it('is labeled sample and every item carries concept, level, technique and role', () => {
    expect(module.label).toBe('sample');
    for (const item of module.items) {
      expect(item.concept && item.level && item.technique && item.role).toBeTruthy();
      expect(item.choices[item.answer]).toBeTruthy();
    }
  });

  it('rejects an item with no technique, an unknown concept, a duplicate id, or an answer outside the choices', () => {
    const raw = JSON.parse(readFileSync('src/samples/preview/picnic-module.json', 'utf8'));
    const bad = (change: (m: typeof raw) => void) => { const m = structuredClone(raw); change(m); return sampleModuleSchema.safeParse(m).success; };
    expect(bad((m) => { delete m.items[0].technique; })).toBe(false);
    expect(bad((m) => { m.items[0].concept = 'nope'; })).toBe(false);
    expect(bad((m) => { m.items[1].id = m.items[0].id; })).toBe(false);
    expect(bad((m) => { m.items[0].answer = 9; })).toBe(false);
    expect(bad(() => {})).toBe(true);
  });
});

describe('walkthrough', () => {
  it('starts at input and moves to practice only after both input parts', () => {
    let state = initialState();
    expect(view(module, state)).toMatchObject({ stage: 'input', actions: { watched: true, read: true } });
    state = step(module, state, { type: 'watched' });
    expect(view(module, state).stage).toBe('input');
    state = step(module, state, { type: 'read' });
    expect(view(module, state).stage).toBe('practice');
  });

  it('walks every stage in order when every answer is right', () => {
    const seen: string[] = [];
    let state = initialState();
    for (let i = 0; i < 300; i++) {
      const v = view(module, state);
      if (seen.at(-1) !== v.stage) seen.push(v.stage);
      if (v.stage === 'ready' && !state.progress.wantsDeeper && !state.examStarted) { state = step(module, state, { type: 'deeper' }); continue; }
      if (v.stage === 'exam' && !state.examStarted) { state = step(module, state, { type: 'exam' }); continue; }
      if (v.stage === 'complete') break;
      state = step(module, state, v.item ? { type: 'answer', right: true } : v.actions.watched ? { type: 'watched' } : { type: 'read' });
    }
    expect(seen).toEqual(['input', 'practice', 'diagnostic', 'adaptive', 'ready', 'deeper', 'exam', 'complete']);
  });

  it('can skip going deeper: ready then the sample exam then complete', () => {
    let state = play(initialState(), true, stageIs('ready'));
    expect(view(module, state).next).toMatch(/ready for the practice test/);
    state = step(module, state, { type: 'exam' });
    state = play(state, true, stageIs('complete'));
    expect(view(module, state).stage).toBe('complete');
  });

  it('explains the next step in plain words and levels in engine words', () => {
    const state = play(initialState(), true, stageIs('adaptive'));
    const v = view(module, state);
    expect(v.item?.role).toBe('adaptive');
    expect(v.next).toMatch(/practised|lock it in|next level|missed|review/);
    expect(v.concepts).toHaveLength(2);
    expect(v.concepts[0]!.levels.map((l) => l.level)).toEqual(['remember', 'understand', 'apply', 'analyze', 'evaluate']);
    expect(v.toStrengthen.length).toBeGreaterThan(0);
  });

  it('marks set finish, ready, and a good place to stop as moments', () => {
    const state = play(initialState(), true, stageIs('ready'));
    const words = view(module, state).moments.join(' | ');
    expect(words).toMatch(/Set finished/);
    expect(words).toMatch(/ready for the practice test/);
    const longer = play(state, true, () => false);
    expect(view(module, longer).moments.length).toBeGreaterThan(0);
  });

  it('a miss comes back as a reason and never moves the stage forward', () => {
    let state = play(initialState(), true, stageIs('adaptive'));
    state = step(module, state, { type: 'answer', right: false });
    const v = view(module, state);
    expect(v.lastWords).toMatch(/miss/);
    expect(v.stage).toBe('adaptive');
  });

  it('shows a good place to stop after four sets', () => {
    let state = play(initialState(), true, stageIs('adaptive'));
    state = play(state, true, (s) => s.sets.length >= 4 || view(module, s).stage !== 'adaptive');
    state = play(state, true, (s) => s.sets.length >= 4 || view(module, s).stuck);
    expect(state.sets.length).toBe(4);
    expect(view(module, state).moments).toContain('Good place to stop: you finished several sets.');
  });

  it('the exam stage is one stage for the heading and the stage list, also when chosen straight from ready', () => {
    let state = play(initialState(), true, stageIs('ready'));
    expect(view(module, state)).toMatchObject({ stage: 'ready', skipped: [] });
    state = step(module, state, { type: 'exam' });
    let v = view(module, state);
    expect(v.stageLabel).toBe('exam');
    expect(v.stage).toBe('exam');
    expect(v.skipped).toEqual(['deeper']);
    expect(v.stagesSeen).not.toContain('deeper');
    state = play(state, true, stageIs('complete'));
    v = view(module, state);
    expect(v.stage).toBe('complete');
    expect(v.skipped).toEqual(['deeper']);
  });

  it('going deeper does not mark the optional stage skipped', () => {
    let state = play(initialState(), true, stageIs('ready'));
    state = step(module, state, { type: 'deeper' });
    state = play(state, true, stageIs('exam'));
    expect(view(module, state).skipped).toEqual([]);
    expect(view(module, state).stagesSeen).toContain('deeper');
  });

  it('shows a comeback when a missed concept is later answered right and the set finishes', () => {
    let state = play(initialState(), true, stageIs('adaptive'));
    const missedItem = view(module, state).item!;
    state = step(module, state, { type: 'answer', right: false });
    expect(state.missed).toContain(missedItem.concept);
    for (let i = 0; i < 30 && state.sets.length === 0; i++) {
      if (!view(module, state).item) break;
      state = step(module, state, { type: 'answer', right: true });
    }
    const title = module.concepts.find((c) => c.id === missedItem.concept)!.title;
    expect(state.sets.length).toBeGreaterThan(0);
    expect(view(module, state).moments).toContain(`Comeback on ${title}.`);
  });

  it('records a level first shown before the closing answer of the set', () => {
    let state = play(initialState(), true, stageIs('adaptive'));
    let early: { concept: string; level: string } | undefined;
    for (let i = 0; i < 60 && !early && view(module, state).item; i++) {
      state = step(module, state, { type: 'answer', right: true });
      // Shown on an answer that is not the closing one, and the set is still open.
      if (state.openLevels.length > 0 && state.openSet.asked > 0 && state.openSet.asked < 5) early = state.openLevels[0];
    }
    expect(early).toBeDefined();
    const setsBefore = state.sets.length;
    while (state.sets.length === setsBefore) state = step(module, state, { type: 'answer', right: true });
    const title = module.concepts.find((c) => c.id === early!.concept)!.title;
    expect(view(module, state).moments).toContain(`${title}: ${early!.level} level shown.`);
  });

  it('keeps going when everything is missed: the sample says it ran out and start over works', () => {
    let state = play(initialState(), true, stageIs('adaptive'));
    state = play(state, false, (s) => view(module, s).stuck);
    expect(view(module, state).stuck).toBe(true);
    expect(view(module, step(module, state, { type: 'restart' })).stage).toBe('input');
  });

  it('does not change the old state', () => {
    const state = initialState();
    step(module, state, { type: 'watched' });
    expect(state.progress.watched).toBe(false);
  });
});

describe('build-time walkthrough', () => {
  const walk = buildWalkthrough(module);
  it('walks every stage in order and ends complete, with a miss along the way', () => {
    const seen: string[] = [];
    for (const frame of walk.frames) if (seen.at(-1) !== frame.view.stage) seen.push(frame.view.stage);
    expect(seen).toEqual(['input', 'practice', 'diagnostic', 'adaptive', 'ready', 'deeper', 'exam', 'complete']); // once the exam is started it shows as one stage, also when a miss sends a concept back to practice
    expect(walk.frames.some((f) => f.did.includes('a miss'))).toBe(true);
    expect(walk.frames.at(-1)!.view.stage).toBe('complete');
  });
  it('shows the exam as one stage, and a ready-to-exam walk marks going deeper skipped only when it was not taken', () => {
    expect(walk.frames.at(-1)!.view.skipped).toEqual([]);
    const skipped = new Set<string>();
    let state = play(initialState(), true, stageIs('ready'));
    state = step(module, state, { type: 'exam' });
    for (const s of view(module, state).skipped) skipped.add(s);
    expect([...skipped]).toEqual(['deeper']);
  });
  it('ships no answer index and no correctness or key fields', () => {
    expect(JSON.stringify(walk)).not.toMatch(/"(?:answer|correct|key|rationales?|answer_key)"/);
  });
});
