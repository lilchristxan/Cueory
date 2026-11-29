// The module-path sample walkthrough (docs/design/module-mastery-path.md, next step 2).
//
// Pure rules, no browser code: one labeled everyday sample module is driven by the real engine (module-path.ts and
// momentum.ts). The page only shows what `view` returns and sends actions to `step`. Nothing here is clinical.

import {
  GATE_LEVELS, DEEPER_LEVELS, THINKING_LEVELS, emptyProgress, isShown, levelStatus, nextStep, recordModuleAnswer, stageOf, summarize,
  type LevelStatus, type ModuleItem, type ModuleProgress, type ModuleShape, type Stage, type Technique, type ThinkingLevel,
} from './module-path';
import { SET_SIZE, momentsAfterSet, type Moment, type SetResult } from './momentum';

import type { SampleItem, SampleModule, SampleRole } from './module-path-preview-schema';
export type { SampleItem, SampleModule, SampleRole };

/** Both techniques the sample's active-practice stage offers. */
const PRACTICE_TECHNIQUES: readonly Technique[] = ['flashcards', 'learning questions'];
/** How many exam items end the sample exam. */
const EXAM_LENGTH = 3;
const MOMENT_LIMIT = 6;

export interface PreviewState {
  progress: ModuleProgress;
  /** Adaptive items already answered, in order (the engine's "used" list). */
  used: readonly string[];
  diagnosticDone: readonly string[];
  examDone: readonly string[];
  examStarted: boolean;
  sets: readonly SetResult[];
  openSet: SetResult;
  /** Concepts with an adaptive miss not yet answered right (ids). */
  missed: readonly string[];
  /** Concepts recovered while the open set is running (ids), for the comeback message. */
  openComebacks: readonly string[];
  /** Levels first shown while the open set is running, so none is lost to the closing answer. */
  openLevels: readonly { concept: string; level: string }[];
  /** Newest first. */
  moments: readonly Moment[];
  /** What the last answer was, so the screen can say it in words. */
  last?: { right: boolean; itemId: string };
  /** A count that makes the engine's tie-breaking repeatable. */
  turns: number;
}

export type PreviewAction =
  | { type: 'watched' }
  | { type: 'read' }
  | { type: 'answer'; right: boolean }
  | { type: 'deeper' }
  | { type: 'exam' }
  | { type: 'restart' };

export function initialState(): PreviewState {
  return { progress: emptyProgress(), used: [], diagnosticDone: [], examDone: [], examStarted: false, sets: [], openSet: { right: 0, asked: 0 }, missed: [], openComebacks: [], openLevels: [], moments: [], turns: 0 };
}

export function shapeOf(module: SampleModule): ModuleShape {
  return { concepts: module.concepts.map((concept) => concept.id), practiceTechniques: PRACTICE_TECHNIQUES };
}

const engineItem = (item: SampleItem): ModuleItem => ({ id: item.id, concept: item.concept, level: item.level, technique: item.technique });
const pool = (module: SampleModule, role: SampleRole): SampleItem[] => module.items.filter((item) => item.role === role);

/** Plain words for the engine's reasons, so a student knows why something came up. */
const REASON_WORDS: Record<string, string> = {
  'you missed this recently': 'You missed something like this recently, so it comes back.',
  'not practised yet': 'You have not practised this yet.',
  'one more to lock it in': 'One more of these will lock it in.',
  'next level up': 'You are ready for the next level up.',
  'due for review': 'This one is due for a review.',
};

/** A small repeatable stand-in for chance, so the sample behaves the same on every run. */
function seeded(turns: number): () => number {
  let seed = (turns * 2654435761) >>> 0;
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Pick = { item: SampleItem; role: SampleRole } | undefined;

interface Plan {
  stage: Stage;
  pick: Pick;
  /** The engine's next step in words, or what the stage asks for when there is no adaptive step. */
  words: string;
  /** Set when the sample has run out of items for the concepts still learning. */
  stuck: boolean;
}

function plan(module: SampleModule, state: PreviewState): Plan {
  const shape = shapeOf(module);
  const { progress } = state;
  const stage = stageOf(shape, progress);
  const byId = new Map(module.items.map((item) => [item.id, item]));
  if (stage === 'input') {
    return { stage, pick: undefined, words: 'Start with the input: watch the sample video and read the sample reading.', stuck: false };
  }
  if (stage === 'practice') {
    const technique = PRACTICE_TECHNIQUES.find((t) => !progress.practised.includes(t));
    const item = pool(module, 'practice').find((candidate) => candidate.technique === technique);
    return { stage, pick: item ? { item, role: 'practice' } : undefined, words: `Try each way of studying once. Next: ${technique ?? 'none left'}.`, stuck: false };
  }
  if (stage === 'diagnostic') {
    const item = pool(module, 'diagnostic').find((candidate) => !state.diagnosticDone.includes(candidate.id));
    return { stage, pick: item ? { item, role: 'diagnostic' } : undefined, words: 'A short quiz shows where you stand, so practice starts in the right place.', stuck: false };
  }
  if (stage === 'complete') return { stage, pick: undefined, words: 'The sample module is complete.', stuck: false };
  if (state.examStarted) {
    const item = pool(module, 'exam').find((candidate) => !state.examDone.includes(candidate.id));
    return { stage, pick: item ? { item, role: 'exam' } : undefined, words: 'Sample exam: a few mixed items to finish the module.', stuck: false };
  }
  if (stage === 'adaptive' || stage === 'deeper') {
    const result = nextStep(
      shape, progress, pool(module, 'adaptive').map(engineItem),
      { usedIds: state.used, recentTechniques: state.used.slice(-4).map((id) => byId.get(id)!.technique), recentConcepts: state.used.slice(-4).map((id) => byId.get(id)!.concept) },
      seeded(state.turns), stage === 'deeper' ? DEEPER_LEVELS : GATE_LEVELS,
    );
    if (result.kind === 'step') {
      const item = byId.get(result.id)!;
      return { stage, pick: { item, role: 'adaptive' }, words: REASON_WORDS[result.reason] ?? result.reason, stuck: false };
    }
    if (result.kind === 'no content') {
      return { stage, pick: undefined, words: 'The sample has no more items for the concepts still learning here. Start over to try again.', stuck: true };
    }
    return { stage, pick: undefined, words: 'Every concept is shown at these levels.', stuck: false };
  }
  if (stage === 'ready') {
    return { stage, pick: undefined, words: 'You are ready for the practice test. Go deeper first, or take the sample exam now.', stuck: false };
  }
  if (stage === 'exam') {
    return { stage, pick: undefined, words: 'You went deeper. The sample exam is next.', stuck: false };
  }
  return { stage, pick: undefined, words: 'The sample module is complete.', stuck: false };
}

const shownKeys = (module: SampleModule, progress: ModuleProgress): Set<string> => {
  const keys = new Set<string>();
  for (const concept of module.concepts) {
    for (const level of THINKING_LEVELS) {
      if (isShown(levelStatus(progress.concepts.get(concept.id)?.[level]))) keys.add(`${concept.id}|${level}`);
    }
  }
  return keys;
};

const titleOf = (module: SampleModule, id: string): string => module.concepts.find((c) => c.id === id)?.title ?? id;

/** Closes the open set (if it has answers), adds its moments and returns the new state. */
function closeSet(module: SampleModule, state: PreviewState, wasReady: boolean): PreviewState {
  if (state.openSet.asked === 0) return state;
  const sets = [...state.sets, state.openSet];
  const levelsShown = state.openLevels.map((shown) => ({ concept: titleOf(module, shown.concept), level: shown.level }));
  const comebacks = state.openComebacks.map((id) => titleOf(module, id));
  const nowReady = !wasReady && ['ready', 'exam'].includes(stageOf(shapeOf(module), state.progress));
  const fresh = momentsAfterSet(sets, { levelsShown, comebacks, nowReady });
  return { ...state, sets, openSet: { right: 0, asked: 0 }, openComebacks: [], openLevels: [], moments: [...fresh.reverse(), ...state.moments].slice(0, MOMENT_LIMIT) };
}

/** Applies one action and returns the new state. The old state is not changed. */
export function step(module: SampleModule, state: PreviewState, action: PreviewAction): PreviewState {
  if (action.type === 'restart') return initialState();
  const current = plan(module, state);
  const turns = state.turns + 1;
  if (action.type === 'watched') return { ...state, turns, progress: { ...state.progress, watched: true } };
  if (action.type === 'read') return { ...state, turns, progress: { ...state.progress, read: true } };
  if (action.type === 'deeper') {
    return current.stage === 'ready' ? { ...state, turns, progress: { ...state.progress, wantsDeeper: true } } : state;
  }
  if (action.type === 'exam') {
    return current.stage === 'ready' || current.stage === 'exam' ? { ...state, turns, examStarted: true } : state;
  }
  const pick = current.pick;
  if (!pick) return state;
  const { item, role } = pick;
  const last = { right: action.right, itemId: item.id };
  if (role === 'practice') {
    return { ...state, turns, last, progress: { ...state.progress, practised: [...state.progress.practised, item.technique] } };
  }
  const detail = { technique: item.technique, itemId: item.id, ...(role === 'diagnostic' ? { source: 'diagnostic' as const } : {}), ...(role === 'exam' ? { source: 'practice exam' as const } : {}) };
  const progress = recordModuleAnswer(state.progress, item.concept, item.level, action.right, detail);
  if (role === 'diagnostic') {
    const diagnosticDone = [...state.diagnosticDone, item.id];
    const diagnosed = pool(module, 'diagnostic').every((candidate) => diagnosticDone.includes(candidate.id));
    return { ...state, turns, last, diagnosticDone, progress: { ...progress, diagnosed } };
  }
  if (role === 'exam') {
    const examDone = [...state.examDone, item.id];
    return { ...state, turns, last, examDone, progress: { ...progress, examDone: examDone.length >= Math.min(EXAM_LENGTH, pool(module, 'exam').length) } };
  }
  const before = shownKeys(module, state.progress);
  const wasReady = ['ready', 'exam'].includes(current.stage);
  const newlyShown = [...shownKeys(module, progress)].filter((key) => !before.has(key)).map((key) => {
    const [concept, level] = key.split('|') as [string, string];
    return { concept, level };
  });
  const recovered = action.right && state.missed.includes(item.concept);
  const next: PreviewState = {
    ...state, turns, last, progress, used: [...state.used, item.id],
    missed: action.right ? state.missed.filter((id) => id !== item.concept) : state.missed.includes(item.concept) ? state.missed : [...state.missed, item.concept],
    openComebacks: recovered && !state.openComebacks.includes(item.concept) ? [...state.openComebacks, item.concept] : state.openComebacks,
    openLevels: [...state.openLevels, ...newlyShown],
    openSet: { right: state.openSet.right + (action.right ? 1 : 0), asked: state.openSet.asked + 1 },
  };
  // A set ends after SET_SIZE answers, or earlier when the stage moves on, so the last few answers still get a finish line.
  const stageAfter = stageOf(shapeOf(module), progress);
  const full = next.openSet.asked >= SET_SIZE;
  return full || stageAfter !== current.stage ? closeSet(module, next, wasReady) : next;
}

export interface LevelWord { level: ThinkingLevel; status: LevelStatus }
export interface ConceptWords { id: string; title: string; levels: LevelWord[] }

export interface ViewModel {
  stage: Stage;
  /** Short plain label for the stage. */
  stageLabel: string;
  /** What the engine says comes next, in plain words. */
  next: string;
  stuck: boolean;
  item?: { id: string; prompt: string; choices: readonly string[]; answer: number; concept: string; level: ThinkingLevel; technique: Technique; role: SampleRole };
  /** Which non-answer controls the stage offers. */
  actions: { watched: boolean; read: boolean; deeper: boolean; exam: boolean };
  inputDone: { watched: boolean; read: boolean };
  concepts: ConceptWords[];
  /** Concepts still short of the practice-test levels (from summarize), by title. */
  toStrengthen: string[];
  moments: string[];
  openSet: SetResult;
  /** How the last answer went, in words. */
  lastWords?: string;
  stagesSeen: readonly Stage[];
  /** Optional stages the student chose not to take (going deeper, when they went straight to the exam). */
  skipped: readonly Stage[];
}

export const STAGE_ORDER: readonly Stage[] = ['input', 'practice', 'diagnostic', 'adaptive', 'ready', 'deeper', 'exam', 'complete'];
export const STAGE_LABELS: Record<Stage, string> = {
  input: 'input', practice: 'practice', diagnostic: 'diagnostic', adaptive: 'adaptive practice', ready: 'ready', deeper: 'going deeper', exam: 'exam', complete: 'complete',
};

export function momentWords(moment: Moment): string {
  switch (moment.kind) {
    case 'set done': return `Set finished: ${moment.right} of ${moment.asked} right.`;
    case 'clean set': return 'Set finished: every answer right.';
    case 'comeback': return `Comeback on ${moment.concept}.`;
    case 'level shown': return `${moment.concept}: ${moment.level} level shown.`;
    case 'ready for the practice test': return 'You are ready for the practice test.';
    case 'good place to stop': return moment.why === 'tiring' ? 'Good place to stop: results are slipping, so a rest helps.' : 'Good place to stop: you finished several sets.';
  }
}

export function view(module: SampleModule, state: PreviewState): ViewModel {
  const { stage, pick, words, stuck } = plan(module, state);
  const summary = summarize(shapeOf(module), state.progress);
  const concepts: ConceptWords[] = module.concepts.map((concept) => ({
    id: concept.id,
    title: concept.title,
    levels: THINKING_LEVELS.map((level) => ({ level, status: levelStatus(state.progress.concepts.get(concept.id)?.[level]) })),
  }));
  const choosing = !state.examStarted && stage === 'ready';
  // One active stage for the heading and the stage list: a student who chose the exam from Ready is in the exam.
  const shownStage: Stage = state.examStarted && stage !== 'complete' ? 'exam' : stage;
  const skipped: Stage[] = (shownStage === 'exam' || shownStage === 'complete') && !state.progress.wantsDeeper ? ['deeper'] : [];
  return {
    stage: shownStage,
    stageLabel: STAGE_LABELS[shownStage],
    next: words,
    stuck,
    ...(pick ? { item: { ...pick.item, role: pick.role } } : {}),
    actions: { watched: stage === 'input' && !state.progress.watched, read: stage === 'input' && !state.progress.read, deeper: choosing, exam: choosing || (stage === 'exam' && !state.examStarted) },
    inputDone: { watched: state.progress.watched, read: state.progress.read },
    concepts,
    toStrengthen: summary.toStrengthen.map((id) => module.concepts.find((c) => c.id === id)?.title ?? id),
    moments: state.moments.map(momentWords),
    openSet: state.openSet,
    ...(state.last ? { lastWords: state.last.right ? 'That one was right.' : 'That one was a miss. It can come back later.' } : {}),
    stagesSeen: STAGE_ORDER.filter((candidate) => STAGE_ORDER.indexOf(candidate) <= STAGE_ORDER.indexOf(shownStage) && !skipped.includes(candidate)),
    skipped,
  };
}
