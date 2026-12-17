import { describe, expect, it } from 'vitest';
import { precipitationGLSL } from '../../src/scripts/sky/glsl/precipitation';

// Whitespace and comments are not part of the shader contract. Pin the
// approved formulas, including aspect correction and compositing order.
const compact = (source: string) => source.replace(/\/\/[^\n]*/g, '').replace(/\s+/g, '');
const shader = compact(precipitationGLSL);
const reference = (source: string) => expect(shader).toContain(compact(source));

describe('w8 precipitation GLSL', () => {
  it('preserves both rain layers, slant, fall speed, hash, shape and haze', () => {
    reference('for (int L = 0; L < 2; L++)');
    reference('vec2 q = vec2(P.x * (70. + fl * 45.) + uv.y * (10. + fl * 6.), uv.y * (3. + fl) + T * (2.6 + fl * 1.4));');
    reference('float id = floor(q.x); float r = h1(vec2(id, fl + 1.)); float y = fract(q.y + r * 9.); float fx = fract(q.x);');
    reference('float sk = step(.45, r) * smoothstep(0., .15, y) * (1. - smoothstep(.15, .3, y)) * (1. - smoothstep(0., .25, abs(fx - .5) * 2.));');
    reference('col = mix(col, vec3(.78, .82, .9) * (d * .8 + .32), sk * RN * (.28 + fl * .12));');
    reference('col = mix(col, vec3(.5, .53, .58) * (d + .1), RN * .22);');
  });

  it('preserves all three snow layers, sway, density, flake radius and haze', () => {
    reference('for (int L = 0; L < 3; L++)');
    reference('float s = 13. + fl * 9.;');
    reference('vec2 q = vec2(P.x * s + sin(uv.y * 3. + T * .6 + fl * 2.) * .35 + fl * 5., uv.y * s + T * (1. + fl * .45));');
    reference('vec2 id = floor(q); vec2 f = fract(q); float r = h1(id + fl * 13.); vec2 o = .22 + .56 * h2(id + 1.7);');
    reference('col = mix(col, vec3(.95, .97, 1.) * (d * .8 + .28), (1. - smoothstep(0., .05 + .07 * r, length(f - o))) * step(.4, r) * SN * (.95 - fl * .2));');
    reference('col = mix(col, vec3(.74, .77, .82) * (d + .13), SN * .28);');
  });

  it('preserves fast sparse oval hail and its daylight response', () => {
    reference('vec2 q = vec2(P.x * 95. + uv.y * 9., uv.y * 30. + T * 16.); vec2 id = floor(q); vec2 f = fract(q);');
    reference('col = mix(col, vec3(.94, .96, 1.) * (d * .75 + .32), (1. - smoothstep(.14, .3, length((f - .5) * vec2(1., .8)))) * step(.9, h1(id)) * HL);');
  });

  it('keeps rain then snow then hail and gates every blend by its weather uniform', () => {
    const blends = [...shader.matchAll(/col=mix\(col,.*?;/g)].map((match) => match[0]);
    expect(blends).toHaveLength(5);
    expect(blends.map((blend) => blend.match(/\b(RN|SN|HL)\b/)?.[0]
      ?? blend.match(/RN|SN|HL/)?.[0])).toEqual(['RN', 'RN', 'SN', 'SN', 'HL']);
    expect(shader).not.toMatch(/uniform|gl_FragColor|voidmain/);
  });

  it('uses ordered smoothstep edges for portable inverse snow and hail masks', () => {
    const smoothstep = (a: number, b: number, x: number) => {
      const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    for (const radius of [.05, .085, .12]) {
      expect(1 - smoothstep(0, radius, 0)).toBe(1);
      expect(1 - smoothstep(0, radius, radius / 2)).toBeCloseTo(.5);
      expect(1 - smoothstep(0, radius, radius)).toBe(0);
    }
    expect(1 - smoothstep(.14, .3, .14)).toBe(1);
    expect(1 - smoothstep(.14, .3, .22)).toBeCloseTo(.5);
    expect(1 - smoothstep(.14, .3, .3)).toBe(0);
  });
});
