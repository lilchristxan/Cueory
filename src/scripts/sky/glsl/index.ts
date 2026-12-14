/**
 * W10 / #1545: common shader setup and ordering.
 * Reference chunks are temporary, exact-source integration stubs until w4–w9
 * land. Statically bundled owner exports replace stubs when present; remove
 * the stubs and use direct imports after all owner modules have landed.
 * Keep the shared noise, coordinate setup, tone mapping and dither here.
 */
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

const referenceStubs: Record<ChunkName, ShaderChunk> = {
  atmosphere: { body: `float d=smoothstep(-3.,12.,a),civ=smoothstep(-18.,-3.,a),nt=1.-smoothstep(-18.,-7.,a);
 float glow=exp(-pow((a+1.5)/6.5,2.));
 vec3 zen=mix(vec3(.004,.006,.016),vec3(.045,.085,.24),civ);zen=mix(zen,vec3(.12,.34,.78),d);
 vec3 hor=mix(vec3(.012,.016,.032),vec3(.16,.2,.36),civ);hor=mix(hor,vec3(.60,.77,.95),d);
 vec3 col=mix(hor,zen,pow(clamp(uv.y,0.,1.),.5));
 float dx=abs(uv.x-SX);
 vec3 gc=mix(vec3(1.,.36,.12),vec3(1.,.72,.36),smoothstep(0.,.25,uv.y));
 col+=gc*glow*exp(-dx*dx*5.)*exp(-uv.y*3.2)*.95+vec3(1.,.55,.3)*glow*exp(-uv.y*6.)*.22;
 float anti=smoothstep(.45,.95,dx)*exp(-pow((a+3.)/3.,2.));
 col=mix(col,vec3(.62,.42,.5),anti*exp(-pow((uv.y-.16)/.07,2.))*.45);
 col=mix(col,vec3(.14,.17,.3),anti*smoothstep(.1,0.,uv.y)*.5);` },
  stars: { declarations: `vec3 stars(vec2 uv,float as,float a){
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
}`, body: 'col+=stars(uv,as,a);' },
  bodies: { body: `vec2 S=vec2(SX*as,SY);float ds=distance(P,S),sr=.0058;
 vec3 sc=mix(vec3(1.,.42,.14),vec3(1.,.96,.88),smoothstep(-1.,22.,a));
 float sv=smoothstep(-1.5,-.2,a)*(1.-ST*.9);
 col+=sc*(smoothstep(sr,sr*.8,ds)*6.+exp(-ds*40.)*1.1+exp(-ds*8.)*.5)*sv;
 vec2 M=vec2(MX*as,MY),mp=P-M;float mr=.0062,dm=length(mp),e1=1.2/R.y;
 vec2 sd=normalize(S-M+vec2(1e-4));float mx=dot(mp,sd),my=dot(mp,vec2(-sd.y,sd.x));
 float inD=smoothstep(mr,mr-e1,dm),term=.56*sqrt(max(mr*mr-my*my,0.));
 float lit=inD*smoothstep(term-e1,term+e1,mx),mv=smoothstep(-1.,1.,MA);
 col=mix(col,vec3(.97,.95,.88),lit*mv*mix(1.,.55,d));
 col+=(vec3(.5,.6,.8)*inD*(1.-lit)*.035+vec3(.7,.78,1.)*exp(-dm*30.)*.09)*mv*nt;` },
  clouds: { body: `float z=1./(uv.y+.22);
 vec2 cp=vec2((P.x-as*.5)*z*1.1,z*1.9)+vec2(T*.03,T*.008);
 float n=fbm(cp+.8*fbm(cp*.6+vec2(T*.006,T*.004)));
 float cov=mix(.15,1.,CL);
 float c=CL<.01?0.:smoothstep(.92-cov*.62,1.1-cov*.62,n+.12*CL)*smoothstep(0.,.12,uv.y+.04);
 c=clamp(c+(ST*.55+SN*.6)*smoothstep(.25,.65,n),0.,1.);
 vec3 lt=mix(vec3(1.),sc*vec3(1.,.8,.7)+.12,glow*.85)*(d*.95+glow*.6+.045)+vec3(.03,.04,.065)*nt;
 float thick=smoothstep(.55,1.05,n);
 vec3 cc=mix(lt,lt*.5,thick*(.55+ST*.4));
 cc=mix(cc,vec3(.28,.30,.34)*(d*.9+glow*.4+.07),ST*.75);
 cc+=sc*exp(-ds*4.)*(1.-thick)*1.2*sv;
 col=mix(col,cc,c*.97);
 col*=mix(1.,.55,ST*.8);` },
  precipitation: { body: `for(int L=0;L<2;L++){float fl=float(L);vec2 q=vec2(P.x*(70.+fl*45.)+uv.y*(10.+fl*6.),uv.y*(3.+fl)+T*(2.6+fl*1.4));
  float id=floor(q.x),r=h1(vec2(id,fl+1.)),y=fract(q.y+r*9.),fx=fract(q.x);
  float sk=step(.45,r)*smoothstep(0.,.15,y)*(1.-smoothstep(.15,.3,y))*(1.-smoothstep(0.,.25,abs(fx-.5)*2.));
  col=mix(col,vec3(.78,.82,.9)*(d*.8+.32),sk*RN*(.28+fl*.12));}
 col=mix(col,vec3(.5,.53,.58)*(d+.1),RN*.22);
 for(int L=0;L<3;L++){float fl=float(L),s=13.+fl*9.;vec2 q=vec2(P.x*s+sin(uv.y*3.+T*.6+fl*2.)*.35+fl*5.,uv.y*s+T*(1.+fl*.45));
  vec2 id=floor(q),f=fract(q);float r=h1(id+fl*13.);vec2 o=.22+.56*h2(id+1.7);
  col=mix(col,vec3(.95,.97,1.)*(d*.8+.28),smoothstep(.05+.07*r,0.,length(f-o))*step(.4,r)*SN*(.95-fl*.2));}
 col=mix(col,vec3(.74,.77,.82)*(d+.13),SN*.28);
 {vec2 q=vec2(P.x*95.+uv.y*9.,uv.y*30.+T*16.);vec2 id=floor(q),f=fract(q);
  col=mix(col,vec3(.94,.96,1.)*(d*.75+.32),smoothstep(.3,.14,length((f-.5)*vec2(1.,.8)))*step(.9,h1(id))*HL);}` },
  lightning: { body: `col+=FL*vec3(.75,.8,1.)*(.25+c*.9);
 if(FL>.35){float bx=BX+(fbm(vec2(uv.y*7.,BS))-.5)*.16+(fbm(vec2(uv.y*30.,BS+3.))-.5)*.03;
  float w=abs(uv.x-bx)*as;col+=vec3(.9,.93,1.)*(exp(-w*900.)+exp(-w*120.)*.35)*step(uv.y,.78)*FL;}` },
};

/** Declarations precede main; bodies execute in reference compositing order. */
export function assembleFragmentShader(chunks: Partial<Record<ChunkName, ShaderChunk>> = {}): string {
  const parts = order.map((name) => chunks[name] ?? referenceStubs[name]);
  return [preamble, ...parts.map((part) => part.declarations ?? ''), 'void main(){',
    mainStart, ...parts.map((part) => part.body), finish, '}'].join('\n');
}

// The optional, compile-time Vite imports let this branch be checked before
// the six parallel shader packages land. They never load remote code.
const modules = import.meta.glob<Record<string, unknown>>(
  ['./atmosphere.ts', './stars.ts', './bodies.ts', './clouds.ts', './precipitation.ts', './lightning.ts'],
  { eager: true },
);
function ownerSource(name: ChunkName): string | undefined {
  const value = modules[`./${name}.ts`]?.[`${name}GLSL`];
  return typeof value === 'string' ? value : undefined;
}
const chunks: Partial<Record<ChunkName, ShaderChunk>> = {};
for (const name of ['atmosphere', 'bodies', 'precipitation'] as const) {
  const body = ownerSource(name);
  if (body !== undefined) chunks[name] = { body };
}
const starsSource = ownerSource('stars');
if (starsSource !== undefined) chunks.stars = { declarations: starsSource, body: 'col+=stars(uv,as,a);' };
const lightningSource = ownerSource('lightning');
if (lightningSource !== undefined) chunks.lightning = { declarations: lightningSource, body: 'col = applyLightning(col, uv, as, c);' };
const cloudsSource = ownerSource('clouds');
if (cloudsSource !== undefined) chunks.clouds = {
  declarations: cloudsSource,
  body: 'float c = applyClouds(col, uv, as, P, d, glow, nt, sc, ds, sv);',
};
// Do not mark this draft ready until the six owner modules are in staging,
// the temporary reference stubs are removed, and the real assembly is tested.
export const fragmentShader = assembleFragmentShader(chunks);
