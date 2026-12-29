import { useId } from 'react';
import type { PillSpec } from '../../lib/medkit/types';

export interface PillGeom {
  /** viewBox */
  x: number;
  y: number;
  w: number;
  h: number;
  /** centre of the pill's body, for placing and turning it */
  cx: number;
  cy: number;
}

const ROUND = { rx: 28, ry: 28, cx: 32, cy: 31 };
const OVAL = { rx: 36, ry: 22, cx: 40, cy: 27 };
const CAPSULE = { w: 96, h: 44 };

export function pillGeom(pill: PillSpec, half = false): PillGeom {
  if (pill.shape === 'capsule') return { x: 0, y: 0, w: CAPSULE.w, h: CAPSULE.h, cx: 48, cy: 20 };
  const g = pill.shape === 'round' ? ROUND : OVAL;
  if (half) return { x: g.cx - g.rx - 4, y: 0, w: g.rx + 14, h: g.cy * 2 + 4, cx: g.cx - g.rx / 2, cy: g.cy };
  return { x: 0, y: 0, w: g.cx * 2, h: g.cy * 2 + 6, cx: g.cx, cy: g.cy };
}

/** Fixed wobble for the chalky cut edge, so a half always looks the same. */
const JITTER = [0, 1.1, -0.8, 1.4, -1.2, 0.7, -0.5, 1.3, -1.0, 0.6, -1.4, 0.9, -0.4, 1.2, -0.9, 0.3];

function cutEdge(x: number, y0: number, y1: number, dir: 1 | -1, amp: number): string {
  const n = 12;
  let d = '';
  for (let i = 0; i <= n; i++) {
    const t = dir === 1 ? i / n : 1 - i / n;
    d += `${i === 0 ? 'M' : 'L'}${(x + JITTER[i % JITTER.length] * amp).toFixed(2)} ${(y0 + (y1 - y0) * t).toFixed(2)} `;
  }
  return d;
}

/** The drawing alone, as a group in the pill's own coordinates (see pillGeom). Used by Pill and by the tray. */
export function PillArt({ pill, half = false }: { pill: PillSpec; half?: boolean }) {
  const uid = useId().replace(/:/g, '');
  const id = (n: string) => `mkp-${uid}-${n}`;
  const cls = `mk-pill mk-pill--${pill.color}`;

  if (pill.shape === 'capsule') {
    const capCls = `mk-pill mk-pill--${pill.color}`;
    const bodyCls = `mk-pill mk-pill--${pill.color2 ?? pill.color}`;
    const bodyD = 'M18 8 H54 V32 H18 A12 12 0 0 1 18 8 Z';
    const capD = 'M48 7.6 Q46 7.6 46 9.6 V30.4 Q46 32.4 48 32.4 H78 A12.4 12.4 0 0 0 78 7.6 Z';
    const grad = (k: string) => (
      <linearGradient id={id(k)} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" className="mk-pill-s-a" />
        <stop offset="0.38" className="mk-pill-s-b" />
        <stop offset="0.85" className="mk-pill-s-c" />
        <stop offset="1" className="mk-pill-s-c2" />
      </linearGradient>
    );
    return (
      <g>
        <defs>
          <radialGradient id={id('sh')} cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" className="mk-pill-shadow-in" />
            <stop offset="1" className="mk-pill-shadow-out" />
          </radialGradient>
          <linearGradient id={id('seam')} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" className="mk-pill-seam-a" />
            <stop offset="1" className="mk-pill-seam-b" />
          </linearGradient>
          <clipPath id={id('bc')}><path d={bodyD} /></clipPath>
          <clipPath id={id('cc')}><path d={capD} /></clipPath>
        </defs>
        <ellipse cx="50" cy="35.5" rx="42" ry="5.5" fill={`url(#${id('sh')})`} />
        <g className={bodyCls}>
          <defs>{grad('bg')}</defs>
          <path d={bodyD} fill={`url(#${id('bg')})`} />
          <g clipPath={`url(#${id('bc')})`}>
            <rect x="40" y="6" width="14" height="28" fill={`url(#${id('seam')})`} />
          </g>
          <rect x="15" y="11" width="29" height="2.6" rx="1.3" className="mk-pill-gloss" />
          <rect x="16" y="26.6" width="24" height="1.6" rx="0.8" className="mk-pill-rim" />
        </g>
        <g className={capCls}>
          <defs>{grad('cg')}</defs>
          <path d={capD} fill={`url(#${id('cg')})`} />
          <path d="M46 9.6 V30.4" className="mk-pill-lip" />
          <rect x="52" y="10.6" width="28" height="2.6" rx="1.3" className="mk-pill-gloss" />
          <rect x="52" y="26.6" width="24" height="1.6" rx="0.8" className="mk-pill-rim" />
        </g>
        {pill.imprint ? (
          <text x="30" y="23" fontSize="6.5" className="mk-pill-imprint-dark" textAnchor="middle">{pill.imprint}</text>
        ) : null}
      </g>
    );
  }

  const g = pill.shape === 'round' ? ROUND : OVAL;
  const { rx, ry, cx, cy } = g;
  // Whole tablet: an ellipse. Half tablet: the left half of it with a flat, rough cut on the right.
  const shapeD = half
    ? `M${cx} ${cy - ry} A${rx} ${ry} 0 0 0 ${cx} ${cy + ry} ${cutEdge(cx, cy + ry, cy - ry, 1, 0.9).replace(/^M[^L]*/, '')}Z`
    : `M${cx - rx} ${cy} A${rx} ${ry} 0 1 0 ${cx + rx} ${cy} A${rx} ${ry} 0 1 0 ${cx - rx} ${cy} Z`;
  const faceStrip = half ? cutEdge(cx, cy - ry + 3, cy + ry - 3, 1, 0.8) : '';
  const stripBack = half
    ? `${faceStrip}${cutEdge(cx + 5, cy + ry - 3, cy - ry + 3, 1, 0.8).replace(/^M/, 'L')} Z`
    : '';
  const hlx = cx - rx * 0.32;
  const hly = cy - ry * 0.42;

  return (
    <g className={cls}>
      <defs>
        <radialGradient id={id('sh')} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" className="mk-pill-shadow-in" />
          <stop offset="1" className="mk-pill-shadow-out" />
        </radialGradient>
        <radialGradient id={id('face')} cx="0.34" cy="0.28" r="0.85">
          <stop offset="0" className="mk-pill-s-a" />
          <stop offset="0.55" className="mk-pill-s-b" />
          <stop offset="1" className="mk-pill-s-c" />
        </radialGradient>
        <linearGradient id={id('edge')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" className="mk-pill-edge-hi" />
          <stop offset="0.5" className="mk-pill-edge-mid" />
          <stop offset="1" className="mk-pill-edge-lo" />
        </linearGradient>
        <radialGradient id={id('hl')} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" className="mk-pill-hl-in" />
          <stop offset="1" className="mk-pill-hl-out" />
        </radialGradient>
        <linearGradient id={id('chalk')} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" className="mk-pill-chalk-a" />
          <stop offset="0.6" className="mk-pill-chalk-b" />
          <stop offset="1" className="mk-pill-chalk-c" />
        </linearGradient>
        <clipPath id={id('clip')}><path d={shapeD} /></clipPath>
      </defs>
      <ellipse cx={half ? cx - rx * 0.1 : cx} cy={cy + ry * 0.82} rx={half ? rx * 0.95 : rx * 0.98} ry={ry * 0.26} fill={`url(#${id('sh')})`} />
      {half ? <path d={stripBack} fill={`url(#${id('chalk')})`} className="mk-pill-cutface" /> : null}
      <path d={shapeD} fill={`url(#${id('face')})`} />
      <g clipPath={`url(#${id('clip')})`}>
        <path d={shapeD} fill="none" stroke={`url(#${id('edge')})`} strokeWidth="7" />
        <ellipse cx={hlx} cy={hly} rx={rx * 0.5} ry={ry * 0.32} fill={`url(#${id('hl')})`} />
        {half ? <path d={cutEdge(cx - 0.5, cy - ry, cy + ry, 1, 0.9)} className="mk-pill-chalk-line" /> : null}
      </g>
      {pill.scored && !half ? (
        <g>
          <line x1={cx + 0.9} y1={cy - ry + 3} x2={cx + 0.9} y2={cy + ry - 3} className="mk-pill-score-light" />
          <line x1={cx} y1={cy - ry + 3} x2={cx} y2={cy + ry - 3} className="mk-pill-score-dark" />
        </g>
      ) : null}
      {pill.imprint && !half ? (
        <g>
          <text x={cx + (pill.scored ? rx * 0.42 : 0) + 0.5} y={cy + 3.4} fontSize={pill.shape === 'round' ? 8 : 9} textAnchor="middle" className="mk-pill-imprint-light">{pill.imprint}</text>
          <text x={cx + (pill.scored ? rx * 0.42 : 0)} y={cy + 2.9} fontSize={pill.shape === 'round' ? 8 : 9} textAnchor="middle" className="mk-pill-imprint-dark">{pill.imprint}</text>
        </g>
      ) : null}
    </g>
  );
}

const WIDTH: Record<'sm' | 'md' | 'lg', number> = { sm: 40, md: 64, lg: 104 };

export function pillLabel(pill: PillSpec, half: boolean): string {
  const shape = pill.shape === 'capsule' ? 'capsule' : half ? 'half tablet' : pill.scored ? 'scored tablet' : 'tablet';
  const colors = pill.shape === 'capsule' && pill.color2 && pill.color2 !== pill.color ? `${pill.color} and ${pill.color2}` : pill.color;
  const shapeWord = pill.shape === 'capsule' ? '' : `${pill.shape} `;
  return `${colors[0].toUpperCase()}${colors.slice(1)} ${shapeWord}${shape}${pill.imprint ? `, imprint ${pill.imprint}` : ''}`;
}

export function Pill({ pill, half = false, size = 'md' }: { pill: PillSpec; half?: boolean; size?: 'sm' | 'md' | 'lg' }) {
  const geom = pillGeom(pill, half);
  const isHalf = half && pill.shape !== 'capsule';
  return (
    <svg
      className={`mk-pill-svg mk-pill-svg--${size}`}
      viewBox={`${geom.x} ${geom.y} ${geom.w} ${geom.h}`}
      width={(WIDTH[size] * geom.w) / (pill.shape === 'capsule' ? 96 : 80)}
      height={(WIDTH[size] * geom.h) / (pill.shape === 'capsule' ? 96 : 80)}
      role="img"
      aria-label={pillLabel(pill, isHalf)}
    >
      <PillArt pill={pill} half={isHalf} />
    </svg>
  );
}
