/**
 * W10 / #1545: common shader setup and ordering.
 * Chunks from w4–w8 are imported directly. The lightning chunk (w9) is still
 * optional: the reference stub is used until its module lands in staging.
 * Keep the shared noise, coordinate setup, tone mapping and dither here.
 */
import { atmosphereGLSL } from './atmosphere';
import { bodiesGLSL } from './bodies';
import { cloudsGLSL } from './clouds';
import { precipitationGLSL } from './precipitation';
import { starsGLSL } from './stars';

export const vertexShader = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';

const preamble = `precision highp float;
uniform vec2 R;uniform float T,SA,SX,SY,MA,MX,MY,CL,ST,RN,FL,BX,BS,HR,SN,HL;
float h1(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec2 h2(vec2 p){return vec2(h1(p),h1(p+17.17));}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<6;i++){v+=a*ns(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return v;}`;
const mainStart = `vec2 uv=gl_FragCoord.xy/R;float as=R.x/R.y;vec2 P=vec2(uv.x*as,uv.y);float a=SA;`;
const finish = `col=1.-exp(-col*1.25);
 col+=(h1(gl_FragCoord.xy+T)-.5)/255.;
 gl_FragColor=vec4(col,1.);`;

type ShaderChunk = { declarations?: string; body: string };
type ChunkName = 'atmosphere' | 'stars' | 'bodies' | 'clouds' | 'precipitation' | 'lightning';
const order: readonly ChunkName[] = ['atmosphere', 'stars', 'bodies', 'clouds', 'precipitation', 'lightning'];

const lightningStub: ShaderChunk = { body: `col+=FL*vec3(.75,.8,1.)*(.25+c*.9);
 if(FL>.35){float bx=BX+(fbm(vec2(uv.y*7.,BS))-.5)*.16+(fbm(vec2(uv.y*30.,BS+3.))-.5)*.03;
  float w=abs(uv.x-bx)*as;col+=vec3(.9,.93,1.)*(exp(-w*900.)+exp(-w*120.)*.35)*step(uv.y,.78)*FL;}` };

const ownerChunks: Partial<Record<ChunkName, ShaderChunk>> = {
  atmosphere: { body: atmosphereGLSL },
  stars: { declarations: starsGLSL, body: 'col+=stars(uv,as,a);' },
  bodies: { body: bodiesGLSL },
  clouds: {
    declarations: cloudsGLSL,
    body: 'float c = applyClouds(col, uv, as, P, d, glow, nt, sc, ds, sv);',
  },
  precipitation: { body: precipitationGLSL },
};

/** Declarations precede main; bodies execute in reference compositing order. */
export function assembleFragmentShader(chunks: Partial<Record<ChunkName, ShaderChunk>> = {}): string {
  const parts = order.map((name) => chunks[name] ?? ownerChunks[name] ?? lightningStub);
  return [preamble, ...parts.map((part) => part.declarations ?? ''), 'void main(){',
    mainStart, ...parts.map((part) => part.body), finish, '}'].join('\n');
}

// Lightning (w9) is optional until its module lands in staging; the compile-time
// glob never loads remote code. Replace with a direct import after #1548 merges.
const lightningModules = import.meta.glob<Record<string, unknown>>('./lightning.ts', { eager: true });
const lightningSource = lightningModules['./lightning.ts']?.lightningGLSL;
export const fragmentShader = assembleFragmentShader(
  typeof lightningSource === 'string'
    ? { lightning: { declarations: lightningSource, body: 'col = applyLightning(col, uv, as, c);' } }
    : {},
);
