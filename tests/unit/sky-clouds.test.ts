import { describe, expect, it } from 'vitest';
import { cloudsGLSL } from '../../src/scripts/sky/glsl/clouds';

// A source-level golden contract: preserve the reference's maths when moving
// it into a function. This deliberately ignores formatting and comments only.
const compact = (source: string) => source.replace(/\/\/[^\n]*/g, '').replace(/\s/g, '');
const shader = compact(cloudsGLSL);

describe('living sky clouds (w7)', () => {
  it('accepts the reference intermediates and returns coverage for lightning', () => {
    expect(shader).toContain(compact(`float applyClouds(inout vec3 col, vec2 uv, float as, vec2 P,
      float d, float glow, float nt, vec3 sc, float ds, float sv) {`));
    expect(shader).toContain('returnc;}');
  });

  it('preserves perspective, drift and domain-warped shared fbm', () => {
    expect(shader).toContain(compact(`
      float z=1./(uv.y+.22);
      vec2 cp=vec2((P.x-as*.5)*z*1.1,z*1.9)+vec2(T*.03,T*.008);
      float n=fbm(cp+.8*fbm(cp*.6+vec2(T*.006,T*.004)));
    `));
  });

  it('preserves clear-sky cutoff, horizon fade and storm/snow coverage', () => {
    expect(shader).toContain(compact(`
      float cov=mix(.15,1.,CL);
      float c=CL<.01?0.:smoothstep(.92-cov*.62,1.1-cov*.62,n+.12*CL)*smoothstep(0.,.12,uv.y+.04);
      c=clamp(c+(ST*.55+SN*.6)*smoothstep(.25,.65,n),0.,1.);
    `));
  });

  it('preserves daylight, twilight, night fill, storm base, and silver lining in order', () => {
    expect(shader).toContain(compact(`
      vec3 lt=mix(vec3(1.),sc*vec3(1.,.8,.7)+.12,glow*.85)*(d*.95+glow*.6+.045)+vec3(.03,.04,.065)*nt;
      float thick=smoothstep(.55,1.05,n);
      vec3 cc=mix(lt,lt*.5,thick*(.55+ST*.4));
      cc=mix(cc,vec3(.28,.30,.34)*(d*.9+glow*.4+.07),ST*.75);
      cc+=sc*exp(-ds*4.)*(1.-thick)*1.2*sv;
      col=mix(col,cc,c*.97);
      col*=mix(1.,.55,ST*.8);
    `));
  });
});
