/**
 * Lay a scene's narration on a timeline: reads the clips folder written by narrate.py, writes timeline.json,
 * captions.vtt and narration.wav (all clips mixed at their start times) into the same folder.
 * usage: node scripts/plan.ts SCENE.json CLIPS_DIR [--outro-seconds N]
 * --outro-seconds shifts the captions later by the length of an intro, so far unused; captions follow the board only.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseScene } from '../src/lib/scene.ts';
import { planTimeline } from '../src/lib/timeline.ts';
import { captions } from '../src/narration/vtt.ts';
import { mix, readWav, seconds, writeWav } from '../src/narration/wav.ts';

const [scenePath, dir] = process.argv.slice(2);
if (!scenePath || !dir) throw new Error('usage: plan.ts SCENE.json CLIPS_DIR');
const scene = parseScene(JSON.parse(readFileSync(scenePath, 'utf8')));
const pcm: Record<string, ReturnType<typeof readWav>> = {};
const durations: Record<string, number> = {};
for (const step of scene.steps) for (const line of step.lines) {
  pcm[line.id] = readWav(readFileSync(join(dir, `${line.id}.wav`)));
  durations[line.id] = seconds(pcm[line.id]);
}
const timeline = planTimeline(scene, durations);
writeFileSync(join(dir, 'timeline.json'), JSON.stringify(timeline, null, 1));
writeFileSync(join(dir, 'captions.vtt'), captions(timeline));
writeFileSync(join(dir, 'narration.wav'), writeWav(mix(timeline.lines.map(l => ({ start: l.start, pcm: pcm[l.id] })), timeline.total)));
console.log(`lines ${timeline.lines.length}, total ${timeline.total.toFixed(2)} s`);
