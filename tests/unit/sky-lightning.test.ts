import { describe, expect, it } from 'vitest';
import { createLightning } from '../../src/scripts/sky/lightning';
import { lightningGLSL } from '../../src/scripts/sky/glsl/lightning';

describe('sky lightning scheduler (#1545, w9)', () => {
  it('starts silent and uses strict storm, rain and time thresholds', () => {
    const sky = createLightning(0, 100);
    expect(sky.update(3100, 1, 1)).toEqual({ FL: 0, BX: .5, BS: 0 });
    expect(sky.update(3101, .8, 1).FL).toBe(0);
    expect(sky.update(3102, 1, .3).FL).toBe(0);
    expect(sky.update(3103, 1, 1).FL).toBeGreaterThan(0);
  });

  it('matches the reference geometry and decay with a single fading pulse for a seeded strike', () => {
    const sky = createLightning(0);
    sky.update(3000, 1, 1);
    const strike = sky.update(3001, 1, 1);
    // First two outputs of the 32-bit LCG for seed 0.
    expect(strike.BX).toBeCloseTo(.15 + .7 * (1013904223 / 4294967296), 12);
    expect(strike.BS).toBeCloseTo(50 * (1196435762 / 4294967296), 12);
    expect(strike.FL).toBeCloseTo(.02 ** .001, 12);
    const fading = sky.update(3051, 0, 0);
    expect(fading.FL).toBeCloseTo(.02 ** .051, 12);
    expect(fading.BX).toBe(strike.BX);
    expect(fading.BS).toBe(strike.BS);
    let sample = fading;
    for (let now = 3151; now <= 3951; now += 100) sample = sky.update(now, 0, 0);
    expect(sample.FL).toBe(0);
  });

  it('scales the next strike interval by rain and uses a strict due-time check', () => {
    // Third seed-0 output controls the reference 1800–6300 ms numerator.
    const delay = 1800 + (3519870697 / 4294967296) * 4500;
    for (const rain of [1, .5]) {
      const sky = createLightning(0);
      const first = sky.update(3001, 1, rain);
      const due = 3001 + delay / rain;
      expect(sky.update(due, 1, rain).BS).toBe(first.BS);
      expect(sky.update(due + 1, 1, rain).BS).not.toBe(first.BS);
    }
  });

  it('caps the reference elapsed time at 100 ms and never uses negative decay', () => {
    const sky = createLightning(0);
    const first = sky.update(10000, 1, 1);
    expect(first.FL).toBeCloseTo(.02 ** .1, 12);
    const next = sky.update(9999, 0, 0);
    expect(next.FL).toBeCloseTo(.02 ** .1, 12);
    expect(sky.update(10000, 0, 0).FL).toBeCloseTo(first.FL, 12);
  });

  // WCAG 2.3.1/G19: no repeated brightening during a strike. Test the
  // scheduler independently of the renderer, without relying on a lucky
  // sampling phase or assuming a particular display refresh rate.
  it.each([5, 15, 24, 30, 60, 120, 144])('at %i fps, each strike has a single decay and strikes are spaced apart', (fps) => {
    for (const seed of [0, 1, 42, 0xffffffff, 123456]) {
      for (const rain of [.301, .5, 1]) {
        const sky = createLightning(seed);
        let previous = { FL: 0, BX: .5, BS: 0 };
        let lastStrike = -Infinity;
        let strikes = 0;
        for (let i = 0; i <= fps * 60; i++) {
          const now = i * 1000 / fps;
          const next = sky.update(now, 1, rain);
          const newStrike = next.BX !== previous.BX || next.BS !== previous.BS;
          if (newStrike) {
            if (now - lastStrike < 1800 / rain || next.FL <= 0) {
              throw new Error('Unexpected strike timing or intensity');
            }
            lastStrike = now;
            strikes++;
          } else if (next.FL > previous.FL) {
            throw new Error('Secondary flash within one strike');
          }
          if (next.FL < 0 || next.FL > 1) throw new Error('FL out of range');
          previous = next;
        }
        expect(strikes).toBeGreaterThan(0);
      }
    }
  });

  it('never produces a second pulse from irregular or repeated timestamps during a strike', () => {
    const sky = createLightning(0);
    let previous = sky.update(3001, 1, 1);
    for (const now of [3001, 3029, 3071, 3065, 3071, 3182, 3200, 3400, 4000, 4100, 4200, 4300]) {
      const next = sky.update(now, 1, 1);
      expect(next.BX).toBe(previous.BX);
      expect(next.BS).toBe(previous.BS);
      expect(next.FL).toBeLessThanOrEqual(previous.FL);
      previous = next;
    }
    expect(previous.FL).toBe(0);
  });

  it('replays identical weather and timestamps with the same seed', () => {
    const a = createLightning(42);
    const b = createLightning(42);
    const c = createLightning(43);
    expect(a.update(4000, 1, 1)).toEqual(b.update(4000, 1, 1));
    expect(a.update(8000, 1, 1)).toEqual(b.update(8000, 1, 1));
    expect(createLightning(42).update(4000, 1, 1).BX).not.toBe(c.update(4000, 1, 1).BX);
    for (let time = 8100; time <= 30000; time += 100) {
      const x = a.update(time, 1, .7);
      expect(x).toEqual(b.update(time, 1, .7));
      expect(x.FL).toBeGreaterThanOrEqual(0);
      expect(x.FL).toBeLessThanOrEqual(1);
      expect(x.BX).toBeGreaterThanOrEqual(.15);
      expect(x.BX).toBeLessThanOrEqual(.85);
      expect(x.BS).toBeGreaterThanOrEqual(0);
      expect(x.BS).toBeLessThan(50);
    }
  });
});

describe('sky lightning shader chunk', () => {
  it('preserves the reference flash, bolt cutoff, noise scales and glow widths', () => {
    expect(lightningGLSL).toContain('FL * vec3(.75,.8,1.) * (.25+c*.9)');
    expect(lightningGLSL).toContain('FL > .35');
    expect(lightningGLSL).toContain('fbm(vec2(uv.y*7.,BS))-.5)*.16');
    expect(lightningGLSL).toContain('fbm(vec2(uv.y*30.,BS+3.))-.5)*.03');
    expect(lightningGLSL).toContain('exp(-w*900.)+exp(-w*120.)*.35');
    expect(lightningGLSL).toContain('step(uv.y,.78) * FL');
  });
});
