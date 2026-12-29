/**
 * W10 / #1545: common shader setup and ordering.
 * Chunks from w4–w9 are imported directly.
 * Keep the shared noise, coordinate setup, tone mapping and dither here.
 */
import { atmosphereGLSL } from './atmosphere';
import { bodiesGLSL } from './bodies';
import { cloudsGLSL } from './clouds';
import { lightningGLSL } from './lightning';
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

const ownerChunks: Record<ChunkName, ShaderChunk> = {
  atmosphere: { body: atmosphereGLSL },
  stars: { declarations: starsGLSL, body: 'col+=stars(uv,as,a);' },
  bodies: { body: bodiesGLSL },
  clouds: {
    declarations: cloudsGLSL,
    body: 'float c = applyClouds(col, uv, as, P, d, glow, nt, sc, ds, sv);',
  },
  precipitation: { body: precipitationGLSL },
  lightning: { declarations: lightningGLSL, body: 'col = applyLightning(col, uv, as, c);' },
};

/** Declarations precede main; bodies execute in reference compositing order. */
export function assembleFragmentShader(chunks: Partial<Record<ChunkName, ShaderChunk>> = {}): string {
  const parts = order.map((name) => chunks[name] ?? ownerChunks[name]);
  return [preamble, ...parts.map((part) => part.declarations ?? ''), 'void main(){',
    mainStart, ...parts.map((part) => part.body), finish, '}'].join('\n');
}

export const fragmentShader = assembleFragmentShader();
