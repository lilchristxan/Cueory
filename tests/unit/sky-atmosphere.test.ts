import { describe, expect, it } from 'vitest';
import { atmosphereGLSL } from '../../src/scripts/sky/glsl/atmosphere';

// The approved reference's main-body expressions, with only the mathematically
// equivalent GLSL portability rewrites (square by multiplication, descending
// smoothstep by complement). Ignore formatting, not numbers or layer order.
const reference = `
float d=smoothstep(-3.,12.,a);
float civ=smoothstep(-18.,-3.,a);
float nt=1.-smoothstep(-18.,-7.,a);
float glowOffset=(a+1.5)/6.5;
float glow=exp(-glowOffset*glowOffset);
vec3 zen=mix(vec3(.004,.006,.016),vec3(.045,.085,.24),civ);
zen=mix(zen,vec3(.12,.34,.78),d);
vec3 hor=mix(vec3(.012,.016,.032),vec3(.16,.2,.36),civ);
hor=mix(hor,vec3(.60,.77,.95),d);
vec3 col=mix(hor,zen,pow(clamp(uv.y,0.,1.),.5));
float dx=abs(uv.x-SX);
vec3 gc=mix(vec3(1.,.36,.12),vec3(1.,.72,.36),smoothstep(0.,.25,uv.y));
col+=gc*glow*exp(-dx*dx*5.)*exp(-uv.y*3.2)*.95+vec3(1.,.55,.3)*glow*exp(-uv.y*6.)*.22;
float antiOffset=(a+3.)/3.;
float anti=smoothstep(.45,.95,dx)*exp(-antiOffset*antiOffset);
float beltOffset=(uv.y-.16)/.07;
col=mix(col,vec3(.62,.42,.5),anti*exp(-beltOffset*beltOffset)*.45);
col=mix(col,vec3(.14,.17,.3),anti*(1.-smoothstep(0.,.1,uv.y))*.5);
`;
const compact = (s: string) => s.replace(/\/\/[^\n]*/g, '').replace(/\s+/g, '');

describe('sky atmosphere GLSL (issue #1545, w4)', () => {
  it('preserves the approved colors, thresholds, factors and compositing order', () => {
    expect(compact(atmosphereGLSL)).toBe(compact(reference));
  });

  it('is a main-body chunk, with no new uniforms or final color output', () => {
    expect(compact(atmosphereGLSL)).not.toMatch(/uniform|voidmain|gl_FragColor/);
    expect(compact(atmosphereGLSL)).toContain('floatnt=1.-smoothstep(-18.,-7.,a);');
    expect(compact(atmosphereGLSL)).toContain('floatdx=abs(uv.x-SX);');
  });
});
