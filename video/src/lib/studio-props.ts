import { parseScene, type BoardScene } from './scene.ts';
import { planTimeline } from './timeline.ts';
import { boardColours, boardType } from './tokens.ts';
import type { BoardProps } from '../templates/board/BoardScene.tsx';

/** A rough clip length for a line with no audio yet: a steady pace of 2.5 words a second, never under a second. */
export const estimateSeconds = (text: string) => Math.max(1, text.trim().split(/\s+/).length / 2.5);

/** Props for the Studio preview: the given scene, a timeline from estimated clip lengths, and the real tokens. */
export function sampleProps(rawScene: unknown, css: string, width = 1920, height = 1080): BoardProps {
  const scene: BoardScene = parseScene(rawScene);
  const durations: Record<string, number> = {};
  for (const step of scene.steps) for (const line of step.lines) durations[line.id] = estimateSeconds(line.text);
  return { scene, timeline: planTimeline(scene, durations), colours: boardColours(css), type: boardType(css), width, height };
}
