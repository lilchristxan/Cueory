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
    for (let i = 0; i < 20; i++) {
      const v = view(module, state);
      if (!v.item || v.stage !== 'adaptive') break;
      state = step(module, state, { type: 'answer', right: i % 2 === 0 });
    }
    expect(view(module, state).moments.join(' ')).toMatch(/Set finished/);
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
    expect(seen).toEqual(['input', 'practice', 'diagnostic', 'adaptive', 'ready', 'deeper', 'exam', 'adaptive', 'complete']); // the exam miss sends one concept back to practice
    expect(walk.frames.some((f) => f.did.includes('a miss'))).toBe(true);
    expect(walk.frames.at(-1)!.view.stage).toBe('complete');
  });
  it('ships no answer index and no correctness or key fields', () => {
    expect(JSON.stringify(walk)).not.toMatch(/"(?:answer|correct|key|rationales?|answer_key)"/);
  });
});
