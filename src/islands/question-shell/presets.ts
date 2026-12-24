import type { Layout, ShellFeatures, SurfaceId } from './types';

const pageFeatures = {
  board: true,
  hideTools: true,
  calculator: false,
  tachyyy: false,
  readAloud: true,
  bookmark: true,
  flag: 'form',
  fullscreen: false,
  crossOut: false,
} satisfies ShellFeatures;

const fullFeatures = {
  ...pageFeatures,
  calculator: {},
  tachyyy: 'stopwatch',
  fullscreen: true,
  crossOut: true,
} satisfies ShellFeatures;

// Countdown takes live session state and an expiration callback, so it is supplied as an override.
export const PRESETS: Record<SurfaceId, { layout: Layout; features: ShellFeatures }> = {
  'math-practice': { layout: 'full', features: { ...fullFeatures } },
  'math-pretest': { layout: 'full', features: { ...fullFeatures, calculator: {} } },
  'math-case': { layout: 'full', features: { ...fullFeatures, calculator: {}, crossOut: false } },
  questions: { layout: 'page', features: { ...pageFeatures, tachyyy: 'stopwatch', crossOut: true } },
  'unit-pretest': { layout: 'page', features: { ...pageFeatures, tachyyy: 'stopwatch', crossOut: true } },
  learn: { layout: 'page', features: { ...pageFeatures, tachyyy: 'stopwatch' } },
  review: { layout: 'page', features: { ...pageFeatures, tachyyy: 'stopwatch' } },
  'fill-in': { layout: 'page', features: { ...pageFeatures, tachyyy: 'stopwatch', crossOut: true } },
  cards: { layout: 'page', features: { ...pageFeatures } },
  'organizer-sort': { layout: 'page', features: { ...pageFeatures } },
  'quiz-taker': { layout: 'page', features: { ...pageFeatures } },
  'fill-in-practice': { layout: 'page', features: { ...pageFeatures } },
  'label-it': { layout: 'page', features: { ...pageFeatures } },
  'pretest-lockdown': { layout: 'page', features: { ...pageFeatures } },
  adaptive: { layout: 'page', features: { ...pageFeatures, tachyyy: 'stopwatch' } },
};
