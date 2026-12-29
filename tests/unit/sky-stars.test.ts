import { describe, expect, it } from 'vitest';
import { starsGLSL } from '../../src/scripts/sky/glsl/stars';

// The approved #1545 fragment is an independent, locked reference fixture.
// Keep its numeric literals and expressions even when formatting is refactored.
const approved = `vec3 stars(vec2 uv,float as,float a){
 vec3 acc=vec3(0.);float px=max(1./R.y,1./1500.);
 for(int l=0;l<3;l++){
  float fl=float(l),sc=38.+fl*46.,N=floor(2.37*as*sc+.5);
  vec2 q=vec2(fract(uv.x/2.37-HR)*N,uv.y*sc);vec2 id=floor(q)+fl*91.,f=fract(q);
  if(h1(id+fl*7.3)>1.-.1/pow(2.,fl)){
   vec2 o=.12+.76*h2(id+3.1);
   float b=pow(h1(id+9.7),5.+fl*2.)*(1.7-fl*.5)+.03;
   float dd=length((f-o)*vec2(2.37*as/N,1./sc));
   float core=exp(-dd*dd/(px*px*(.6+b*1.8)));
   vec3 c=mix(mix(vec3(1.,.74,.52),vec3(.7,.8,1.),h1(id+5.5)),vec3(1.),.5);
   float p1=h1(id+1.3)*6.283,p2=h1(id+2.9)*6.283,f1=5.+h1(id+4.1)*8.,f2=.9+h1(id+6.7)*2.6;
   float amp=.1+.55*exp(-uv.y*4.);
   float sci=1.+amp*sin(T*f1+p1)*sin(T*f2+p2)+amp*.35*sin(T*f1*1.73+p2);
   float vis=smoothstep(0.,2.,(-5.-a)-(1.-clamp(b,0.,1.))*11.);
   acc+=c*core*b*2.4*sci*vis*exp(-.03/(uv.y+.03));
  }
 }
 return acc;
}`;
const compact = (shader: string) => shader.replace(/\s/g, '').replace(/;floatf1=/g, ',f1=');

describe('living sky stars (W5)', () => {
  it('preserves every expression in the approved reference', () => {
    expect(compact(starsGLSL)).toBe(compact(approved));
  });

  it('is a composable function using only the renderer-owned uniforms and hashes', () => {
    expect(starsGLSL).toMatch(/vec3 stars\(vec2 uv, float as, float a\)/);
    expect(starsGLSL).not.toMatch(/\b(?:uniform|precision|main)\b/);
    expect(starsGLSL).not.toMatch(/\b(?:float h1|vec2 h2)\b/);
    const globals = [...new Set(starsGLSL.match(/\b[A-Z]+\b/g))].sort();
    expect(globals).toEqual(['HR', 'N', 'R', 'T']);
  });

  it('wraps the reference drift phase at midnight and moves toward the west', () => {
    const phase = (x: number, hourFraction: number) => {
      const value = x / 2.37 - hourFraction;
      return value - Math.floor(value);
    };
    for (const x of [0, 0.1, 0.5, 0.99, 1]) {
      expect(phase(x, 0)).toBeCloseTo(phase(x, 1), 12);
    }
    expect(phase(0.5 + 2.37 * 0.1, 0.1)).toBeCloseTo(phase(0.5, 0), 12);
    expect(compact(starsGLSL)).toContain('fract(uv.x/2.37-HR)*N');
  });

  it('reveals bright stars before dim stars, with no stars in daytime', () => {
    const visibility = (altitude: number, brightness: number) => {
      const b = Math.max(0, Math.min(1, brightness));
      const x = Math.max(0, Math.min(1, ((-5 - altitude) - (1 - b) * 11) / 2));
      return x * x * (3 - 2 * x);
    };
    expect(visibility(0, 1.7)).toBe(0);
    expect(visibility(-6, 1)).toBeCloseTo(0.5);
    expect(visibility(-6, 0.1)).toBe(0);
    expect(visibility(-10, 1)).toBe(1);
    expect(visibility(-10, 0.1)).toBe(0);
    expect(visibility(-18, 0.03)).toBe(1);
    expect(compact(starsGLSL)).toContain('smoothstep(0.,2.,(-5.-a)-(1.-clamp(b,0.,1.))*11.)');
  });

  it('has stronger twinkle near the horizon and independent per-star phases', () => {
    const amplitude = (y: number) => 0.1 + 0.55 * Math.exp(-y * 4);
    expect(amplitude(0)).toBeCloseTo(0.65);
    expect(amplitude(1)).toBeCloseTo(0.1100736);
    expect(amplitude(0)).toBeGreaterThan(amplitude(1));
    expect(compact(starsGLSL)).toContain('p1=h1(id+1.3)*6.283,p2=h1(id+2.9)*6.283');
    expect(compact(starsGLSL)).toContain('sin(T*f1+p1)*sin(T*f2+p2)');
  });
});
