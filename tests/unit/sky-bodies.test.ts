import { describe, expect, it } from 'vitest';
import { bodiesGLSL } from '../../src/scripts/sky/glsl/bodies';

// CPU oracle for the geometry, paired with assertions on the actual GLSL
// expressions. The unit suite does not require a GPU or browser.
const radians = (degrees: number) => degrees * Math.PI / 180;
const screenX = (azimuth: number) => .5 + (azimuth - 180) / 70 * .46;
function geometry(sa: number, sx: number, ma: number, mx: number) {
  const s = radians(sa), m = radians(ma);
  const delta = radians((screenX(sx) - screenX(mx)) * 70 / .46);
  const phase = Math.max(-1, Math.min(1,
    Math.sin(s) * Math.sin(m) + Math.cos(s) * Math.cos(m) * Math.cos(delta)));
  return {
    phase,
    fraction: (1 - phase) / 2,
    limb: [
      Math.cos(s) * Math.sin(delta),
      Math.sin(s) * Math.cos(m) - Math.cos(s) * Math.sin(m) * Math.cos(delta),
    ],
  };
}
const shader = bodiesGLSL.replace(/\s+/g, '');

describe('w6 celestial body GLSL (#1545)', () => {
  it('keeps the reference screen mapping, angular radii and glare', () => {
    expect(shader).toContain('vec2S=vec2(SX*as,SY)');
    expect(shader).toContain('vec2M=vec2(MX*as,MY)');
    expect(shader).toContain('sr=.0058');
    expect(shader).toContain('mr=.0062');
    expect(2 * .0058 * 45).toBeCloseTo(.522, 3);
    expect(2 * .0062 * 45).toBeCloseTo(.56, 2);
    expect(shader).toContain('smoothstep(sr*.8,sr,ds))*6.');
    expect(shader).toContain('exp(-ds*40.)*1.1+exp(-ds*8.)*.5');
    expect(shader).toContain('smoothstep(-1.5,-.2,a)*(1.-ST*.9)');
    expect(shader).toContain('mix(vec3(1.,.42,.14),vec3(1.,.96,.88),smoothstep(-1.,22.,a))');
  });

  it('uses increasing smoothstep edges, pixel AA, and preserves earthshine and visibility', () => {
    expect(shader).toContain('e1=1.2/R.y');
    expect(shader).toContain('inD=1.-smoothstep(mr-e1,mr,dm)');
    expect(shader).toContain('lit=inD*smoothstep(term-e1,term+e1,mx)');
    expect(shader).toContain('mv=smoothstep(-1.,1.,MA)');
    expect(shader).toContain('vec3(.97,.95,.88),lit*mv*mix(1.,.55,d)');
    expect(shader).toContain('vec3(.5,.6,.8)*inD*(1.-lit)*.035');
    expect(shader).toContain('vec3(.7,.78,1.)*exp(-dm*30.)*.09)*mv*nt');
  });

  it('uses existing position uniforms to compute a varying phase', () => {
    expect(shader).toContain('azDelta=radians((SX-MX)*70./.46)');
    expect(shader).toContain('sunAlt=radians(SA),moonAlt=radians(MA)');
    expect(shader).toContain('clamp(sin(sunAlt)*sin(moonAlt)+cos(sunAlt)*cos(moonAlt)*cos(azDelta),-1.,1.)');
    expect(shader).toContain('term=cosElongation*sqrt(max(mr*mr-my*my,0.))');
    expect(bodiesGLSL).not.toMatch(/\buniform\s/);
    expect(geometry(0, 180, 0, 180).fraction).toBeCloseTo(0);
    expect(geometry(0, 120, 0, 180).fraction).toBeCloseTo(.25);
    expect(geometry(0, 90, 0, 180).fraction).toBeCloseTo(.5);
    expect(geometry(0, 0, 0, 180).fraction).toBeCloseTo(1);
    expect(geometry(45, 180, -45, 180).fraction).toBeCloseTo(.5);
    // The original .56 terminator is approximately a 22% crescent.
    const separation = Math.acos(.56) * 180 / Math.PI;
    expect(geometry(0, 180 - separation, 0, 180).fraction).toBeCloseTo(.22);
  });

  it('lights the sun-facing limb across azimuth wrap, including degenerate conjunction', () => {
    expect(shader).toContain('vec2(cos(sunAlt)*sin(azDelta),sin(sunAlt)*cos(moonAlt)-cos(sunAlt)*sin(moonAlt)*cos(azDelta))');
    expect(shader).toContain('limbLength>1e-5?towardSun/limbLength:vec2(1.,0.)');
    expect(geometry(0, 1, 0, 359).limb[0]).toBeGreaterThan(0);
    expect(geometry(0, 359, 0, 1).limb[0]).toBeLessThan(0);
    expect(geometry(20, 180, 0, 180).limb[1]).toBeGreaterThan(0);
    expect(geometry(-20, 180, 0, 180).limb[1]).toBeLessThan(0);
    expect(Math.hypot(...geometry(0, 180, 0, 180).limb)).toBeCloseTo(0);
  });

  it('retains cloud-consumed main locals rather than hiding them in a new scope', () => {
    expect(shader).toContain('floatds=distance(P,S)');
    expect(shader).toContain('vec3sc=mix(');
    expect(shader).toContain('floatsv=smoothstep(');
    expect(shader).not.toContain('voidmain(');
  });
});
