import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sceneFiles, sceneProblems } from '../../scripts/check-video-scene.mjs';

const load = (name: string) => JSON.parse(readFileSync(new URL(`../../tests/fixtures/video-scene/video-scene.${name}.sample.json`, import.meta.url), 'utf8'));

describe('video scene checker', () => {
  it('finds and accepts both fake samples', () => {
    expect(sceneFiles()).toHaveLength(2);
    expect(sceneProblems(load('illustrated'))).toEqual([]);
    expect(sceneProblems(load('worked'))).toEqual([]);
  });
  it('requires an objective and timed lines in order', () => {
    const scene = load('worked');
    scene.objectives = [];
    scene.lines[1].start = 1;
    const text = sceneProblems(scene).join(' | ');
    expect(text).toMatch(/objective id/);
    expect(text).toMatch(/starts before the previous line ends/);
  });
  it('requires every region to be written by a line and boxes to sit inside the picture', () => {
    const scene = load('illustrated');
    delete scene.lines[1].region;
    scene.regions[0].w = 70;
    const text = sceneProblems(scene).join(' | ');
    expect(text).toMatch(/region "door" is never written/);
    expect(text).toMatch(/region "roof" must be a real box/);
  });
  it('keeps steps in narration order and ties each to a real line', () => {
    const scene = load('worked');
    scene.steps[0].line = 'l3';
    scene.steps[2].line = 'nope';
    scene.steps[1].ink = 'red';
    const text = sceneProblems(scene).join(' | ');
    expect(text).toMatch(/out of order|does not exist/);
    expect(text).toMatch(/ink must be/);
  });
  it('keeps the two kinds apart', () => {
    const scene = load('illustrated');
    scene.steps = [];
    expect(sceneProblems(scene).join()).toMatch(/not steps/);
    expect(sceneProblems({ ...load('worked'), kind: 'oops' }).join()).toMatch(/kind of/);
  });
});
