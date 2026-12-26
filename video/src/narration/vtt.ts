import type { Timeline } from '../lib/timeline.ts';

export function stamp(seconds: number): string {
  const ms = Math.round(seconds * 1000);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(h)}:${p(m)}:${p(s)}.${p(r, 3)}`;
}

/** A WebVTT caption file: one cue per narration line, shown exactly as written in the scene. */
export function captions(timeline: Timeline, offset = 0): string {
  const cues = timeline.lines.map((l, i) => `${i + 1}\n${stamp(l.start + offset)} --> ${stamp(l.end + offset)}\n${l.text}\n`);
  return `WEBVTT\n\n${cues.join('\n')}`;
}
