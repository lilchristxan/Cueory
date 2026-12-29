import type { BoardScene } from './scene.ts';

/** Seconds of quiet before a step's first line, between lines of one step, and after the last line of a step. */
export const LEAD = 0.35;
export const LINE_GAP = 0.3;
export const STEP_PAUSE = 0.9;
export const HOLD_END = 3.5;

export interface LineTime { id: string; step: string; text: string; start: number; end: number }
export interface StepTime { id: string; start: number; end: number }
export interface Timeline { lines: LineTime[]; steps: StepTime[]; total: number }

/**
 * Lay the narration on a timeline. `durations` maps a line id to the length of its audio clip in seconds. A step's
 * writing starts with the step; its lines are spoken one after another; the board clears when the next step starts.
 */
export function planTimeline(scene: BoardScene, durations: Record<string, number>): Timeline {
  const lines: LineTime[] = [];
  const steps: StepTime[] = [];
  let cursor = 0;
  for (const step of scene.steps) {
    const start = cursor;
    let t = start + LEAD;
    for (const line of step.lines) {
      const d = durations[line.id];
      if (!(d > 0)) throw new Error(`no audio length for line "${line.id}"`);
      lines.push({ id: line.id, step: step.id, text: line.text, start: t, end: t + d });
      t += d + Math.max(LINE_GAP, line.pauseAfter);
    }
    const last = lines[lines.length - 1];
    const lastLine = step.lines[step.lines.length - 1];
    const end = last.end + lastLine.pauseAfter + STEP_PAUSE;
    steps.push({ id: step.id, start, end });
    cursor = end;
  }
  const lastEnd = lines[lines.length - 1].end;
  return { lines, steps, total: Math.max(cursor, lastEnd + HOLD_END) };
}

/** When an item appears, in seconds: its line's start plus the chosen fraction of that line. */
export function momentOf(timeline: Timeline, on: string, fraction: number): number {
  const line = timeline.lines.find(l => l.id === on);
  if (!line) throw new Error(`no line "${on}"`);
  return line.start + fraction * (line.end - line.start);
}

/** The step the given time falls in (the last step holds to the end). */
export function stepAt(timeline: Timeline, t: number): StepTime {
  const hit = timeline.steps.find(s => t >= s.start && t < s.end);
  return hit ?? timeline.steps[timeline.steps.length - 1];
}
