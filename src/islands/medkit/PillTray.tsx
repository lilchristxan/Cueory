import { useEffect, useId, useState } from 'react';
import type { PillSpec } from '../../lib/medkit/types';
import { cupHalves, halvesText, trayFromHalves, trayReduce, type TrayAction, type TrayState } from '../../lib/medkit/pills';
import { PillArt, pillGeom, pillLabel } from './Pill';

export interface PillTrayProps {
  pill: PillSpec;
  splittable: boolean;
  /** Half tablets in the cup (controlled). Setting it to 0 empties the tray. */
  halves: number;
  onChange: (halves: number) => void;
  onSplitRefused?: () => void;
  /** True once the step is answered correctly: every control is disabled so the cup cannot change. */
  locked?: boolean;
  testId?: string;
}

const PILE = [
  { x: 52, y: 114, r: -20 }, { x: 84, y: 126, r: 35 }, { x: 66, y: 98, r: 80 },
  { x: 98, y: 106, r: -50 }, { x: 40, y: 142, r: 10 }, { x: 88, y: 150, r: -75 },
];
const SPARE = [
  { x: 163, y: 116, r: 0 }, { x: 207, y: 116, r: 180 }, { x: 174, y: 126, r: 12 }, { x: 196, y: 106, r: 192 },
];
const CUP_COLS = [-12, 13];
const CUP_ROT = [14, -28, 62, -12, 40, -50, 8, 75, -35, 22, -68, 30];
const CUP_JIT = [0, -2, 1, 2, -1, 0, -2, 1, 2, 0, -1, 1];

function Placed({ pill, half, x, y, r, s, className }: { pill: PillSpec; half?: boolean; x: number; y: number; r: number; s: number; className?: string }) {
  const g = pillGeom(pill, half);
  return (
    <g className={className}>
      <g transform={`translate(${x} ${y}) rotate(${r}) scale(${s}) translate(${-g.cx} ${-g.cy})`}>
        <PillArt pill={pill} half={half} />
      </g>
    </g>
  );
}

function Icon({ children }: { children: React.ReactNode }) {
  return <svg viewBox="0 0 24 24" className="mk-tray-btn-icon" aria-hidden="true" focusable="false">{children}</svg>;
}

export function PillTray({ pill, splittable, halves, onChange, onSplitRefused, locked = false, testId = 'pill-tray' }: PillTrayProps) {
  const uid = useId().replace(/:/g, '');
  const id = (n: string) => `mkt-${uid}-${n}`;
  const [state, setState] = useState<TrayState>(() => trayFromHalves(halves));

  useEffect(() => {
    if (cupHalves(state) === halves) return;
    setState(halves === 0 ? { cup: [], spare: 0 } : trayFromHalves(halves));
  }, [halves]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = (action: TrayAction) => {
    if (locked) return;
    const r = trayReduce(state, action, splittable);
    if (r.refused) onSplitRefused?.();
    if (r.state === state) return;
    setState(r.state);
    const next = cupHalves(r.state);
    if (next !== cupHalves(state)) onChange(next);
  };

  const inCup = cupHalves(state);
  const isCapsule = pill.shape === 'capsule';
  const halfOk = !isCapsule;
  const cupS = isCapsule ? 0.6 : 0.68;
  const summary = `Pill tray. ${pillLabel(pill, false)} in stock. ${state.spare} cut ${state.spare === 1 ? 'half' : 'halves'} waiting on the splitter. In the cup: ${halvesText(inCup)}.`;

  return (
    <div className="mk-tray" data-testid={testId}>
      <svg className="mk-tray-scene" viewBox="0 0 360 180" role="img" aria-label={summary}>
        <defs>
          <linearGradient id={id('mat')} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="mk-tray-mat-a" />
            <stop offset="1" className="mk-tray-mat-b" />
          </linearGradient>
          <linearGradient id={id('amber')} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="mk-tray-amber-a" />
            <stop offset="0.5" className="mk-tray-amber-b" />
            <stop offset="1" className="mk-tray-amber-c" />
          </linearGradient>
          <linearGradient id={id('spl')} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="mk-tray-spl-a" />
            <stop offset="0.6" className="mk-tray-spl-b" />
            <stop offset="1" className="mk-tray-spl-c" />
          </linearGradient>
          <linearGradient id={id('trough')} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="mk-tray-trough-out" />
            <stop offset="0.5" className="mk-tray-trough-in" />
            <stop offset="1" className="mk-tray-trough-out" />
          </linearGradient>
          <linearGradient id={id('blade')} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="mk-tray-blade-a" />
            <stop offset="1" className="mk-tray-blade-b" />
          </linearGradient>
          <linearGradient id={id('glass')} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" className="mk-tray-glass-a" />
            <stop offset="0.3" className="mk-tray-glass-b" />
            <stop offset="0.75" className="mk-tray-glass-b" />
            <stop offset="1" className="mk-tray-glass-a" />
          </linearGradient>
          <radialGradient id={id('soft')} cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" className="mk-pill-shadow-in" />
            <stop offset="1" className="mk-pill-shadow-out" />
          </radialGradient>
          <clipPath id={id('cup')}><path d="M259 40 H341 L329 150 Q329 155 324 155 H276 Q271 155 271 150 Z" /></clipPath>
        </defs>

        <rect x="2" y="2" width="356" height="176" rx="16" fill={`url(#${id('mat')})`} />
        <rect x="2" y="2" width="356" height="176" rx="16" className="mk-tray-mat-edge" />

        {/* stock bottle on its side, and a small pile */}
        <g transform="rotate(-6 50 40)">
          <ellipse cx="52" cy="66" rx="48" ry="6" fill={`url(#${id('soft')})`} />
          <rect x="14" y="20" width="62" height="44" rx="9" fill={`url(#${id('amber')})`} />
          <rect x="70" y="30" width="10" height="24" rx="2" fill={`url(#${id('amber')})`} />
          <rect x="22" y="30" width="38" height="24" rx="2" className="mk-tray-bottle-label" />
          <rect x="18" y="24" width="52" height="4" rx="2" className="mk-tray-bottle-gloss" />
          <rect x="82" y="26" width="16" height="32" rx="3" className="mk-tray-cap" />
          {[88, 92, 96].map((x) => <line key={x} x1={x} y1="27" x2={x} y2="57" className="mk-tray-cap-rib" />)}
        </g>
        {PILE.map((p, i) => (
          <Placed key={i} pill={pill} x={p.x} y={p.y} r={isCapsule ? p.r * 1.5 : p.r} s={isCapsule ? 0.5 : 0.52} />
        ))}

        {/* splitter */}
        <ellipse cx="185" cy="154" rx="62" ry="7" fill={`url(#${id('soft')})`} />
        <rect x="128" y="66" width="114" height="86" rx="14" fill={`url(#${id('spl')})`} />
        <rect x="128" y="66" width="114" height="86" rx="14" className="mk-tray-lid" />
        <rect x="148" y="94" width="74" height="42" rx="8" fill={`url(#${id('trough')})`} />
        <line x1="185" y1="96" x2="185" y2="134" className="mk-tray-tick" />
        <rect x="138" y="56" width="94" height="32" rx="7" className="mk-tray-lid" />
        <rect x="146" y="82" width="78" height="6" rx="2" fill={`url(#${id('blade')})`} />
        <rect x="144" y="52" width="10" height="9" rx="3" className="mk-tray-hinge" />
        <rect x="216" y="52" width="10" height="9" rx="3" className="mk-tray-hinge" />
        {Array.from({ length: state.spare }, (_, i) => {
          const p = SPARE[i];
          return (
            <Placed key={`s${i}`} pill={pill} half={halfOk} x={p.x} y={p.y} r={halfOk ? p.r : p.r * 0.2} s={0.5} className={i === state.spare - 1 ? 'mk-pill-drop' : undefined} />
          );
        })}

        {/* cup */}
        <ellipse cx="300" cy="158" rx="40" ry="6" fill={`url(#${id('soft')})`} />
        <path d="M259 40 H341 L329 150 Q329 155 324 155 H276 Q271 155 271 150 Z" fill={`url(#${id('glass')})`} />
        <g clipPath={`url(#${id('cup')})`}>
          {state.cup.map((item, i) => {
            const row = Math.floor(i / 2);
            const col = i % 2;
            const last = i === state.cup.length - 1;
            return (
              <Placed
                key={`c${i}`}
                pill={pill}
                half={item === 'half' && halfOk}
                x={300 + CUP_COLS[col] + CUP_JIT[i % CUP_JIT.length]}
                y={134 - row * 11 - (col === 1 ? 4 : 0)}
                r={CUP_ROT[i % CUP_ROT.length]}
                s={item === 'half' && !halfOk ? cupS * 0.8 : cupS}
                className={last ? 'mk-pill-drop' : undefined}
              />
            );
          })}
        </g>
        <path d="M259 40 H341 L329 150 Q329 155 324 155 H276 Q271 155 271 150 Z" className="mk-tray-glass-edge" />
        <ellipse cx="300" cy="40" rx="41" ry="5" className="mk-tray-glass-edge" />
        {[62, 82, 102, 122].map((y, i) => (
          <line key={y} x1={i % 2 ? 266 : 262} y1={y} x2={i % 2 ? 275 : 281} y2={y} className="mk-tray-tick" transform={`translate(${(y - 40) * 0.1} 0)`} />
        ))}
        <rect x="265" y="48" width="5" height="88" rx="2.5" className="mk-tray-glint" transform="rotate(5 267 90)" />
      </svg>

      <p className="mk-tray-count" data-testid="tray-count" aria-live="polite">
        In the cup: {halvesText(inCup)}
      </p>

      <div className="mk-tray-actions">
        <button type="button" className="mk-tray-btn" data-testid="tray-add-whole" disabled={locked} onClick={() => act({ type: 'addWhole' })}>
          <Icon><circle cx="12" cy="12" r="8.5" /><path d="M12 8v8M8 12h8" /></Icon>
          Add a whole tablet
        </button>
        <button type="button" className="mk-tray-btn" data-testid="tray-split" disabled={locked} onClick={() => act({ type: 'split' })}>
          <Icon><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5v17" strokeDasharray="2 2.4" /></Icon>
          Split a tablet
        </button>
        <button type="button" className="mk-tray-btn" data-testid="tray-add-half" disabled={locked || state.spare < 1} onClick={() => act({ type: 'addHalf' })}>
          <Icon><path d="M12 3.5a8.5 8.5 0 0 0 0 17z" /><path d="M17.5 9v6M14.5 12h6" /></Icon>
          Add a half tablet
        </button>
        <button type="button" className="mk-tray-btn" data-testid="tray-remove" disabled={locked || state.cup.length === 0} onClick={() => act({ type: 'removeLast' })}>
          <Icon><path d="M9 7 4.5 11.5 9 16" /><path d="M5 11.5h8.5a5.5 5.5 0 0 1 0 11" transform="translate(0 -3)" /></Icon>
          Take the last one out
        </button>
      </div>
    </div>
  );
}
