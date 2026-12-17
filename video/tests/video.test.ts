import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseScene, sceneProblems, sceneSchema } from '../src/lib/scene.ts';
import { HOLD_END, LEAD, momentOf, planTimeline, stepAt } from '../src/lib/timeline.ts';
import { boardColours, declarations, eveningTokens } from '../src/lib/tokens.ts';
import { captions, stamp } from '../src/narration/vtt.ts';
import { mix, readWav, seconds, writeWav } from '../src/narration/wav.ts';
import { pronunciationDoubts } from '../src/narration/pronounce.ts';
import { muxArgs, outroArgs } from '../src/lib/ffmpeg.ts';
import { estimateSeconds, sampleProps } from '../src/lib/studio-props.ts';
import { boardType } from '../src/lib/tokens.ts';

const sample = JSON.parse(readFileSync(new URL('../fixtures/sample-board.scene.json', import.meta.url), 'utf8'));
const tokens = readFileSync(new URL('../../src/styles/tokens.css', import.meta.url), 'utf8');
const durations = { 's1-a': 2, 's1-b': 1.5, 's2-a': 2, 's2-b': 1 };

describe('scene schema', () => {
  it('accepts the fake sample and fills defaults', () => {
    const scene = parseScene(sample);
    expect(scene.steps).toHaveLength(2);
    const first = scene.steps[0].items[0];
    expect(first.ink).toBe('white');
  });
  it('rejects an item tied to a line of another step', () => {
    const bad = structuredClone(sample);
    bad.steps[0].items[0].on = 's2-a';
    expect(() => parseScene(bad)).toThrow(/not a line of that step/);
  });
  it('rejects duplicate line ids and an unknown template', () => {
    const dup = structuredClone(sample);
    dup.steps[1].lines[0].id = 's1-a';
    expect(sceneProblems(sceneSchema.parse(dup)).join()).toMatch(/appears twice/);
    expect(sceneSchema.safeParse({ ...sample, template: 'illustrated' }).success).toBe(false);
  });
});

describe('timeline', () => {
  const scene = parseScene(sample);
  const tl = planTimeline(scene, durations);
  it('speaks lines in order with a lead and a pause', () => {
    expect(tl.lines[0].start).toBeCloseTo(LEAD);
    expect(tl.lines[1].start).toBeGreaterThan(tl.lines[0].end);
    expect(tl.steps[1].start).toBeGreaterThan(tl.lines[1].end);
    expect(tl.total).toBeCloseTo(tl.lines[3].end + HOLD_END);
  });
  it('honours pauseAfter', () => {
    expect(tl.lines[3].start - tl.lines[2].end).toBeCloseTo(2);
  });
  it('maps an item moment into its line', () => {
    const l = tl.lines[0];
    expect(momentOf(tl, 's1-a', 0.5)).toBeCloseTo((l.start + l.end) / 2);
    expect(stepAt(tl, tl.steps[1].start + 0.1).id).toBe('step-2');
    expect(stepAt(tl, tl.total + 5).id).toBe('step-2');
  });
  it('refuses a missing audio length', () => {
    expect(() => planTimeline(scene, { 's1-a': 1 })).toThrow(/no audio length/);
  });
});

describe('tokens', () => {
  it('reads the Evening palette by name', () => {
    const c = boardColours(tokens);
    expect(c.board).toMatch(/^#[0-9a-f]{6}$/i);
    expect(c.ink).not.toBe(c.board);
    expect(eveningTokens(tokens)['--color-page']).toBe(c.board);
  });
  it('parses declarations and ignores comments', () => {
    expect(declarations('a{--x: #fff; /* --y: #000; */ --z: var(--x);}')).toEqual({ '--x': '#fff', '--z': 'var(--x)' });
  });
});

describe('captions and audio', () => {
  it('formats WebVTT with one cue per line', () => {
    const tl = planTimeline(parseScene(sample), durations);
    const vtt = captions(tl);
    expect(vtt.startsWith('WEBVTT\n\n1\n00:00:00.350 --> 00:00:02.350\nSample step one')).toBe(true);
    expect(vtt.split(' --> ').length - 1).toBe(4);
    expect(stamp(3661.5)).toBe('01:01:01.500');
  });
  it('round-trips and mixes WAV', () => {
    const a = { rate: 1000, samples: new Float32Array([0.5, -0.5, 0.25]) };
    const back = readWav(writeWav(a));
    expect(back.rate).toBe(1000);
    expect(Array.from(back.samples).map(x => Math.round(x * 100) / 100)).toEqual([0.5, -0.5, 0.25]);
    const m = mix([{ start: 0.002, pcm: a }], 0.01);
    expect(m.samples.length).toBe(10);
    expect(m.samples[2]).toBeCloseTo(0.5, 2);
    expect(seconds(a)).toBeCloseTo(0.003);
  });
});

describe('pronunciation check', () => {
  it('flags digits and symbols, accepts a respelling', () => {
    const scene = parseScene(sample);
    scene.steps[0].lines[0].text = 'Add 3 and 4.';
    expect(pronunciationDoubts(scene).map(d => d.line)).toEqual(['s1-a']);
    scene.steps[0].lines[0].say = 'Add three and four.';
    expect(pronunciationDoubts(scene)).toEqual([]);
  });
});

describe('ffmpeg arguments', () => {
  it('copies the picture when adding sound', () => {
    expect(muxArgs('a.mp4', 'a.wav', 'o.mp4')).toContain('copy');
  });
  it('joins an outro at one size and rate', () => {
    const args = outroArgs('m.mp4', 'o.mp4', { width: 1280, height: 720, fps: 30 }, 'x.mp4').join(' ');
    expect(args).toContain('scale=1280:720');
    expect(args).toContain('concat=n=2:v=1:a=1');
  });
});

describe('studio defaults and type tokens', () => {
  it('builds a valid timeline from the sample scene', () => {
    const props = sampleProps(sample, tokens);
    expect(props.timeline.lines).toHaveLength(4);
    expect(props.timeline.total).toBeGreaterThan(props.timeline.lines[3].end);
    expect(props.colours.board).toMatch(/^#[0-9a-f]{6}$/i);
    expect(estimateSeconds('one')).toBe(1);
  });
  it('reads the font family and a line spacing of at least 1.5 from the tokens', () => {
    const t = boardType(tokens);
    expect(t.family).toBe('Lato');
    expect(t.leading).toBeGreaterThanOrEqual(1.5);
  });
});
