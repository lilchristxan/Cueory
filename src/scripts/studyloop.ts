/**
 * The six-step study loop shown at the top of /learn (Christian's module flow decision, 2026-11-01 and 2026-11-28; the
 * approved phone rendering of 2026-11-30). Plain data and small helpers so they can be unit tested.
 */
export const LOOP_STEPS = [
  { name: 'Watch', icon: 'play', hint: 'A short video', spoken: 'Watch a short video' },
  { name: 'Practice', icon: 'cards', hint: 'Cards and fill-ins', spoken: 'Practice with cards and fill-ins' },
  { name: 'Quiz', icon: 'quiz', hint: 'A quick check', spoken: 'Quiz with a quick check' },
  { name: 'Adapt', icon: 'adapt', hint: 'More on what you missed', spoken: 'Adapt with more on what you missed' },
  { name: 'Test', icon: 'exam', hint: 'A timed set', spoken: 'Test with a timed set' },
  { name: 'Review', icon: 'review', hint: 'Come back later', spoken: 'Review later' },
] as const;

export type LoopIcon = (typeof LOOP_STEPS)[number]['icon'];

/** The one description of the figure that screen readers get (the drawing itself is decorative). */
export function loopAriaLabel(steps: readonly { spoken: string }[] = LOOP_STEPS): string {
  const words = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
  const count = words[steps.length - 1] ?? String(steps.length);
  const list = steps.map((step, index) => `${index + 1} ${step.spoken}`).join(', ');
  return `Study loop, ${count} steps in a circle: ${list}, then back to ${steps[0]?.spoken.split(' ')[0] ?? ''}`;
}

/** "Step 3 of 6" for the centre readout. */
export function stepReadout(index: number, total: number = LOOP_STEPS.length): string {
  return `Step ${index + 1} of ${total}`;
}

const SMALL_WORDS: ReadonlySet<string> = new Set(['to', 'of', 'the', 'a', 'an', 'and', 'in']);

/** The coming-soon card's title: "Unit 1: How to Study For Nursing School" from the lesson's own name. */
export function courseCardTitle(name: string, position: number): string {
  const titled = name
    .trim()
    .split(/\s+/)
    .map((word, index) => (index > 0 && SMALL_WORDS.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(' ');
  return `Unit ${position}: ${titled}`;
}

/** The same title in two lines, as drawn in the rendering: the last two words drop to the second line. */
export function courseCardTitleLines(name: string, position: number): [string, string] {
  const words = courseCardTitle(name, position).split(' ');
  return [words.slice(0, -2).join(' '), words.slice(-2).join(' ')];
}
