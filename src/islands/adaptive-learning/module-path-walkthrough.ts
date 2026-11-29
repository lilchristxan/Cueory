// Build-time walkthrough of the sample module (docs/design/module-mastery-path.md, next step 2).
//
// The real engine (module-path.ts, momentum.ts) runs once while the site is built, in a fixed script. Only the rendered
// screens (frames) reach the browser, so the page ships no engine code, no answer index and no correctness flags.
// Server side only: import this from an .astro page's frontmatter, never from an island.

import { initialState, step, view, type PreviewAction, type PreviewState, type SampleModule, type ViewModel } from './module-path-preview';

/** A screen as the browser gets it: the engine's view without the answer index. */
export type FrameView = Omit<ViewModel, 'item'> & {
  item?: { id: string; prompt: string; choices: readonly string[]; concept: string; level: string; technique: string; role: string };
};

export interface Frame {
  /** What the student did to get here, in words. */
  did: string;
  view: FrameView;
}

export interface Walkthrough {
  title: string;
  note: string;
  conceptTitles: Record<string, string>;
  frames: Frame[];
}

/** Exam answers (counted from 1) the script gets wrong. A miss in adaptive practice can use up this small sample's items, so the only miss is in the exam. */
const MISSES = new Set<number>([2]);
const MAX_FRAMES = 160;

function strip(model: ViewModel): FrameView {
  const { item, ...rest } = model;
  if (!item) return rest;
  const { answer: _answer, ...shown } = item;
  return { ...rest, item: shown };
}

export function buildWalkthrough(module: SampleModule): Walkthrough {
  const frames: Frame[] = [{ did: 'Start of the sample module.', view: strip(view(module, initialState())) }];
  let state: PreviewState = initialState();
  let examAnswers = 0;
  while (frames.length < MAX_FRAMES) {
    const model = view(module, state);
    if (model.stage === 'complete' || model.stuck) break;
    let action: PreviewAction;
    let did: string;
    if (model.item) {
      const right = model.item.role === 'exam' ? !MISSES.has(++examAnswers) : true;
      action = { type: 'answer', right };
      const picked = right ? model.item.choices[model.item.answer] : model.item.choices.find((_, index) => index !== model.item!.answer);
      // This writes the chosen answer and its outcome into the built page, so it must only ever run on the labeled public
      // sample, never on real items (CLAUDE.md rule 1).
      did = `Answered "${picked}" (${right ? 'right' : 'a miss'}).`;
    } else if (model.actions.watched) {
      action = { type: 'watched' };
      did = 'Marked the sample video as watched.';
    } else if (model.actions.read) {
      action = { type: 'read' };
      did = 'Marked the sample reading as read.';
    } else if (model.stage === 'ready' && !state.progress.wantsDeeper && !state.examStarted) {
      action = { type: 'deeper' };
      did = 'Chose to go deeper first.';
    } else if (model.actions.exam) {
      action = { type: 'exam' };
      did = 'Started the sample exam.';
    } else break;
    state = step(module, state, action);
    frames.push({ did, view: strip(view(module, state)) });
  }
  return {
    title: module.title,
    note: module.note,
    conceptTitles: Object.fromEntries(module.concepts.map((concept) => [concept.id, concept.title])),
    frames,
  };
}
