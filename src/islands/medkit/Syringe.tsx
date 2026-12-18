/**
 * A realistic disposable syringe, drawn in millimetres so every syringe shares one scale. With `onChange` the plunger
 * can be dragged, nudged with the buttons or set with the range input (arrow keys one mark, Page Up/Down ten marks).
 * Geometry and arithmetic live in src/lib/medkit/syringes.ts.
 */
import { useId, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { readingText, snap } from '../../lib/medkit/specs';
import { geometry, layout, LUER_HUB, LUER_TIP, magnifierWindow, markCount, nudge, numberText, step, ticks, valueAt, xOf, type Tick } from '../../lib/medkit/syringes';
import type { SyringeSpec } from '../../lib/medkit/types';

export interface SyringeProps {
  spec: SyringeSpec;
  value: number;
  onChange?: (value: number) => void;
  size?: 'sm' | 'md' | 'lg';
  label?: string;
  testId?: string;
}

/** Pixels per millimetre in the small size, the same for every syringe so they compare side by side. */
const SM_PX_PER_MM = 1.6;

const f = (n: number) => Number(n.toFixed(3));

function tickLen(cls: Tick['cls'], inner: number): number {
  if (cls === 'numbered') return inner * 0.42;
  if (cls === 'medium') return inner * 0.3;
  return inner * 0.2;
}

interface HandleProps {
  onPointerDown: (e: PointerEvent<SVGGElement>) => void;
  onPointerMove: (e: PointerEvent<SVGGElement>) => void;
  onPointerUp: (e: PointerEvent<SVGGElement>) => void;
  onPointerCancel: (e: PointerEvent<SVGGElement>) => void;
}

function SyringeArt({ spec, value, handleProps }: { spec: SyringeSpec; value: number; handleProps?: HandleProps }) {
  const g = geometry(spec);
  const L = layout(spec);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const id = (s: string) => `mksyr-${spec.id}-${uid}-${s}`;
  const insulin = spec.kind === 'insulin';
  const cy = L.cy;
  const r = g.barrelD / 2;
  const top = cy - r;
  const inner = g.barrelD - 2 * g.wall;
  const innerTop = cy - inner / 2;
  const sx = xOf(spec, value); // stopper's leading edge: the reading line
  const stopEnd = sx + g.stopperLen;
  const rodEnd = stopEnd + L.rodLen;
  const rodH = inner * 0.78;
  const marks = ticks(spec);
  const fontSize = Math.max(1.1, Math.min(2.4, inner * 0.3));
  const numY = innerTop + inner * 0.44 + fontSize * 1.0;
  const ring = Math.max(0.55, g.stopperLen * 0.2);
  const nd = g.needleD;
  const hubStart = L.needleX + g.needleLen;
  const needleEnd = insulin ? L.barrelX - 4 : hubStart + 1.5;
  const bevel = Math.max(1.2, nd * 3.2);
  const barrelW = L.barrelEnd - L.barrelX;

  return (
    <>
      <defs>
        <linearGradient id={id('barrel')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="mk-syr-s-barrel-a" />
          <stop offset="0.18" className="mk-syr-s-barrel-b" />
          <stop offset="0.55" className="mk-syr-s-barrel-c" />
          <stop offset="0.86" className="mk-syr-s-barrel-d" />
          <stop offset="1" className="mk-syr-s-barrel-e" />
        </linearGradient>
        <linearGradient id={id('liquid')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="mk-syr-s-liquid-a" />
          <stop offset="0.5" className="mk-syr-s-liquid-b" />
          <stop offset="1" className="mk-syr-s-liquid-c" />
        </linearGradient>
        <linearGradient id={id('steel')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="mk-syr-s-steel-a" />
          <stop offset="0.4" className="mk-syr-s-steel-b" />
          <stop offset="1" className="mk-syr-s-steel-c" />
        </linearGradient>
        <linearGradient id={id('rubber')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="mk-syr-s-rubber-a" />
          <stop offset="0.3" className="mk-syr-s-rubber-b" />
          <stop offset="1" className="mk-syr-s-rubber-c" />
        </linearGradient>
        <linearGradient id={id('rod')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="mk-syr-s-rod-a" />
          <stop offset="0.5" className="mk-syr-s-rod-b" />
          <stop offset="1" className="mk-syr-s-rod-c" />
        </linearGradient>
        <linearGradient id={id('hub')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="mk-syr-s-hub-a" />
          <stop offset="0.45" className={`mk-syr-s-hub-b mk-syr-s-hub-b--${spec.id}`} />
          <stop offset="1" className={`mk-syr-s-hub-c mk-syr-s-hub-c--${spec.id}`} />
        </linearGradient>
        <linearGradient id={id('thumb')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className={insulin ? 'mk-syr-s-orange-a' : 'mk-syr-s-rod-a'} />
          <stop offset="0.5" className={insulin ? 'mk-syr-s-orange-b' : 'mk-syr-s-rod-b'} />
          <stop offset="1" className={insulin ? 'mk-syr-s-orange-c' : 'mk-syr-s-rod-c'} />
        </linearGradient>
        <clipPath id={id('inside')}>
          <rect x={f(L.barrelX + g.wall)} y={f(innerTop)} width={f(barrelW - 2 * g.wall)} height={f(inner)} />
        </clipPath>
      </defs>

      {/* Soft contact shadow */}
      <ellipse className="mk-syr-floor" cx={f((L.barrelX + rodEnd) / 2)} cy={f(cy + Math.max(r, g.thumbH / 2) + 0.6)} rx={f((rodEnd - L.barrelX) / 2)} ry="0.55" />

      {/* Steel needle with a bevelled point and a highlight */}
      <path className="mk-syr-needle" fill={`url(#${id('steel')})`} d={`M${f(L.needleX)} ${f(cy + nd / 2)} L${f(L.needleX + bevel)} ${f(cy - nd / 2)} L${f(needleEnd)} ${f(cy - nd / 2)} L${f(needleEnd)} ${f(cy + nd / 2)} Z`} />
      <line className="mk-syr-needle-shine" x1={f(L.needleX + bevel + 0.2)} x2={f(needleEnd)} y1={f(cy - nd * 0.2)} y2={f(cy - nd * 0.2)} strokeWidth={f(Math.max(0.08, nd * 0.22))} />
      <line className="mk-syr-needle-bevel" x1={f(L.needleX)} x2={f(L.needleX + bevel)} y1={f(cy + nd / 2)} y2={f(cy - nd / 2)} />

      {insulin ? (
        // Moulded nose: a short clear cone holding the fixed fine needle.
        <path className="mk-syr-nose" fill={`url(#${id('barrel')})`} d={`M${f(L.barrelX - 5)} ${f(cy - 0.5)} L${f(L.barrelX - 1.6)} ${f(cy - 1.1)} L${f(L.barrelX + 0.6)} ${f(top + 0.4)} L${f(L.barrelX + 0.6)} ${f(cy + r - 0.4)} L${f(L.barrelX - 1.6)} ${f(cy + 1.1)} L${f(L.barrelX - 5)} ${f(cy + 0.5)} Z`} />
      ) : (
        <g>
          <path className="mk-syr-nose" fill={`url(#${id('barrel')})`} d={`M${f(L.barrelX - LUER_TIP - 0.6)} ${f(cy - 1.05)} L${f(L.barrelX - 1.2)} ${f(cy - 1.45)} L${f(L.barrelX + 0.6)} ${f(cy - Math.min(r - 0.3, 3))} L${f(L.barrelX + 0.6)} ${f(cy + Math.min(r - 0.3, 3))} L${f(L.barrelX - 1.2)} ${f(cy + 1.45)} L${f(L.barrelX - LUER_TIP - 0.6)} ${f(cy + 1.05)} Z`} />
          <path className="mk-syr-hub" fill={`url(#${id('hub')})`} d={`M${f(hubStart)} ${f(cy - 0.7)} L${f(hubStart + 3)} ${f(cy - 1.4)} L${f(hubStart + LUER_HUB - 2.4)} ${f(cy - 1.9)} L${f(hubStart + LUER_HUB - 2.4)} ${f(cy - 2.4)} L${f(hubStart + LUER_HUB)} ${f(cy - 2.4)} L${f(hubStart + LUER_HUB)} ${f(cy + 2.4)} L${f(hubStart + LUER_HUB - 2.4)} ${f(cy + 2.4)} L${f(hubStart + LUER_HUB - 2.4)} ${f(cy + 1.9)} L${f(hubStart + 3)} ${f(cy + 1.4)} L${f(hubStart)} ${f(cy + 0.7)} Z`} />
          {[0.42, 0.54, 0.66].map((k) => (
            <line key={k} className="mk-syr-hub-rib" x1={f(hubStart + LUER_HUB * k)} x2={f(hubStart + LUER_HUB * k)} y1={f(cy - 1.5 - k * 0.5)} y2={f(cy + 1.5 + k * 0.5)} />
          ))}
          <rect className="mk-syr-hub-shine" x={f(hubStart + 2.6)} y={f(cy - 1.15)} width={f(LUER_HUB - 5.4)} height="0.32" rx="0.16" />
        </g>
      )}

      {/* Clear polypropylene barrel */}
      <rect className="mk-syr-barrel" x={f(L.barrelX)} y={f(top)} width={f(barrelW)} height={f(g.barrelD)} rx={f(Math.min(1.1, r * 0.3))} fill={`url(#${id('barrel')})`} />

      {/* Inside: liquid to the stopper's front edge, then the rod */}
      <g clipPath={`url(#${id('inside')})`}>
        <rect className="mk-syr-liquid" x={f(L.barrelX)} y={f(innerTop)} width={f(Math.max(0, sx - L.barrelX))} height={f(inner)} fill={`url(#${id('liquid')})`} />
        <rect className="mk-syr-rod" x={f(stopEnd)} y={f(cy - rodH / 2)} width={f(L.rodLen)} height={f(rodH)} fill={`url(#${id('rod')})`} />
        <line className="mk-syr-rod-rib" x1={f(stopEnd)} x2={f(rodEnd)} y1={f(cy)} y2={f(cy)} strokeWidth={f(Math.max(0.3, rodH * 0.16))} />
      </g>

      {/* Black rubber stopper with two sealing rings; the front edge is crisp and sits on the mark */}
      <rect className="mk-syr-air" x={f(sx + ring)} y={f(innerTop)} width={f(g.stopperLen - 2 * ring)} height={f(inner)} />
      <rect className="mk-syr-rubber" x={f(sx + ring * 0.9)} y={f(innerTop + inner * 0.1)} width={f(g.stopperLen - 1.8 * ring)} height={f(inner * 0.8)} fill={`url(#${id('rubber')})`} />
      <rect className="mk-syr-rubber" x={f(sx)} y={f(innerTop)} width={f(ring)} height={f(inner)} rx={f(ring * 0.25)} fill={`url(#${id('rubber')})`} />
      <rect className="mk-syr-rubber" x={f(stopEnd - ring)} y={f(innerTop)} width={f(ring)} height={f(inner)} rx={f(ring * 0.25)} fill={`url(#${id('rubber')})`} />
      <rect className="mk-syr-rubber-shine" x={f(sx + ring * 0.25)} y={f(innerTop + inner * 0.1)} width={f(ring * 0.4)} height={f(inner * 0.14)} rx="0.1" />
      <rect className="mk-syr-rubber-shine" x={f(stopEnd - ring * 0.7)} y={f(innerTop + inner * 0.1)} width={f(ring * 0.4)} height={f(inner * 0.14)} rx="0.1" />
      <rect className="mk-syr-rubber-shine mk-syr-rubber-shine--soft" x={f(sx + ring)} y={f(innerTop + inner * 0.17)} width={f(g.stopperLen - 2 * ring)} height={f(inner * 0.08)} />
      <line className="mk-syr-rubber-edge" x1={f(sx)} x2={f(sx)} y1={f(innerTop)} y2={f(innerTop + inner)} />

      {/* Glassy highlight and soft inner shadow over the contents */}
      <rect className="mk-syr-glint" x={f(L.barrelX + 0.8)} y={f(top + g.barrelD * 0.11)} width={f(barrelW - 1.6)} height={f(Math.max(0.25, g.barrelD * 0.06))} rx={f(g.barrelD * 0.03)} />
      <rect className="mk-syr-glint-soft" x={f(L.barrelX + 0.8)} y={f(top + g.barrelD * 0.2)} width={f(barrelW - 1.6)} height={f(g.barrelD * 0.12)} />
      <rect className="mk-syr-inshadow" x={f(L.barrelX + 0.4)} y={f(innerTop + inner - g.barrelD * 0.09)} width={f(barrelW - 0.8)} height={f(g.barrelD * 0.09)} />
      <line className="mk-syr-wall" x1={f(L.barrelX + 0.5)} x2={f(L.barrelEnd - 0.5)} y1={f(innerTop)} y2={f(innerTop)} />
      <line className="mk-syr-wall" x1={f(L.barrelX + 0.5)} x2={f(L.barrelEnd - 0.5)} y1={f(innerTop + inner)} y2={f(innerTop + inner)} />

      {/* Printed scale: lines from the top edge, numbers under them, the unit past the last line */}
      <g className="mk-syr-print">
        {marks.map((t) => (
          <line key={t.i} className={`mk-syr-tick mk-syr-tick--${t.cls}`} x1={f(t.x)} x2={f(t.x)} y1={f(innerTop)} y2={f(innerTop + tickLen(t.cls, inner))} />
        ))}
        {marks.filter((t) => t.text).map((t) => (
          <text key={`n${t.i}`} className="mk-syr-num" x={f(t.x)} y={f(numY)} fontSize={f(fontSize)}>{t.text}</text>
        ))}
        <text className="mk-syr-unit" x={f(L.xMax + g.tail / 2)} y={f(numY)} fontSize={f(fontSize * (insulin ? 0.7 : 0.9))}>{spec.unit}</text>
        {insulin ? <text className="mk-syr-unit" x={f(L.xMax + g.tail / 2)} y={f(innerTop + inner * 0.3)} fontSize={f(fontSize * 0.62)}>U-100</text> : null}
      </g>

      {/* Finger flange */}
      <rect className="mk-syr-flange" x={f(L.barrelEnd - 0.4)} y={f(cy - g.flangeH / 2)} width={f(g.flangeW)} height={f(g.flangeH)} rx={f(g.flangeW / 2)} fill={`url(#${id('rod')})`} />
      <line className="mk-syr-flange-shine" x1={f(L.barrelEnd + 0.2)} x2={f(L.barrelEnd + 0.2)} y1={f(cy - g.flangeH / 2 + 1)} y2={f(cy + g.flangeH / 2 - 1)} />

      {/* Plunger rod outside the barrel and the thumb rest: the drag handle */}
      <g className={handleProps ? 'mk-syr-handle' : undefined} {...handleProps}>
        {handleProps ? <rect className="mk-syr-hit" x={f(sx - 1)} y={f(cy - g.flangeH / 2)} width={f(rodEnd + g.thumbW - sx + 2)} height={f(g.flangeH)} /> : null}
        <rect className="mk-syr-rod" x={f(L.barrelEnd + g.flangeW - 0.4)} y={f(cy - rodH / 2)} width={f(Math.max(0, rodEnd - L.barrelEnd - g.flangeW + 0.4))} height={f(rodH)} fill={`url(#${id('rod')})`} />
        <line className="mk-syr-rod-rib" x1={f(L.barrelEnd + g.flangeW - 0.4)} x2={f(rodEnd)} y1={f(cy)} y2={f(cy)} strokeWidth={f(Math.max(0.3, rodH * 0.16))} />
        <line className="mk-syr-rod-edge" x1={f(L.barrelEnd + g.flangeW - 0.4)} x2={f(rodEnd)} y1={f(cy - rodH / 2 + 0.12)} y2={f(cy - rodH / 2 + 0.12)} />
        <rect className={insulin ? 'mk-syr-thumb mk-syr-thumb--insulin' : 'mk-syr-thumb'} x={f(rodEnd)} y={f(cy - g.thumbH / 2)} width={f(g.thumbW)} height={f(g.thumbH)} rx={f(g.thumbW * 0.45)} fill={`url(#${id('thumb')})`} />
      </g>
    </>
  );
}

/** The magnifier: the marks round the stopper, several times larger, with the stopper's reading edge. */
function Magnifier({ spec, value }: { spec: SyringeSpec; value: number }) {
  const W = 240;
  const H = 50;
  const M = 14; // side margin so a number at either end is never cut
  const { lo, hi } = magnifierWindow(spec, value);
  const per = (W - 2 * M) / (hi - lo);
  const xm = (i: number) => M + (i - lo) * per;
  const n = markCount(spec);
  const sx = xm(value / spec.step);
  const shown = ticks(spec).filter((t) => t.i >= Math.ceil(lo - M / per) && t.i <= Math.floor(hi + M / per));
  const bandTop = 7;
  const bandH = 38;
  const x0 = Math.max(0, xm(0));
  const xEnd = Math.min(W, xm(n));
  const rubberW = Math.min(per * 3, 36);
  const len = (t: Tick) => (t.cls === 'numbered' ? 16 : t.cls === 'medium' ? 12 : 8);
  return (
    <svg className="mk-syr-mag" viewBox={`0 0 ${W} ${H}`} aria-hidden="true" focusable="false" data-testid="syringe-magnifier">
      <rect className="mk-syr-mag-bg" x="0.5" y={bandTop} width={W - 1} height={bandH} rx="4" />
      <rect className="mk-syr-mag-liquid" x={f(x0)} y={bandTop + 0.5} width={f(Math.max(0, Math.min(sx, W) - x0))} height={bandH - 1} />
      <rect className="mk-syr-mag-rod" x={f(sx + rubberW)} y={bandTop + bandH * 0.22} width={f(Math.max(0, W - 0.5 - sx - rubberW))} height={f(bandH * 0.56)} />
      <rect className="mk-syr-mag-rubber" x={f(sx)} y={bandTop + 0.5} width={f(rubberW)} height={bandH - 1} />
      {xEnd < W ? <rect className="mk-syr-mag-cap" x={f(xEnd)} y={bandTop + 0.5} width={f(W - 0.5 - xEnd)} height={bandH - 1} /> : null}
      {shown.map((t) => {
        const x = xm(t.i);
        const over = x > sx + 0.01 && x < sx + rubberW;
        return (
          <g key={t.i}>
            <line className={over ? 'mk-syr-mag-tick mk-syr-mag-tick--over' : 'mk-syr-mag-tick'} x1={f(x)} x2={f(x)} y1={bandTop} y2={bandTop + len(t)} />
            {t.cls === 'numbered' && t.i > 0 ? <text className={over ? 'mk-syr-mag-num mk-syr-mag-num--over' : 'mk-syr-mag-num'} x={f(x)} y={bandTop + len(t) + 10}>{numberText(spec, t.value)}</text> : null}
          </g>
        );
      })}
      <line className="mk-syr-mag-edge" x1={f(sx)} x2={f(sx)} y1={bandTop} y2={bandTop + bandH} />
      <path className="mk-syr-mag-pointer" d={`M${f(sx - 4.5)} 0 L${f(sx + 4.5)} 0 L${f(sx)} 6 Z`} />
    </svg>
  );
}

export function Syringe({ spec, value, onChange, size = 'md', label, testId }: SyringeProps) {
  const L = layout(spec);
  const svgRef = useRef<SVGSVGElement>(null);
  const grab = useRef<number | null>(null);
  const rangeId = useId();
  const v = snap(spec, value);
  const interactive = typeof onChange === 'function';
  const name = label ?? spec.longName;
  const width = size === 'sm' ? f(L.width * SM_PX_PER_MM) : undefined;
  const height = size === 'sm' ? f(L.height * SM_PX_PER_MM) : undefined;

  const set = (n: number) => {
    if (!onChange) return;
    const s = snap(spec, n);
    if (s !== v) onChange(s);
  };
  const toX = (clientX: number): number => {
    const box = svgRef.current?.getBoundingClientRect();
    if (!box || box.width === 0) return xOf(spec, v);
    return ((clientX - box.left) / box.width) * L.width;
  };
  const release = (e: PointerEvent<SVGGElement>) => {
    grab.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const handleProps: HandleProps | undefined = interactive ? {
    onPointerDown: (e) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      grab.current = toX(e.clientX) - xOf(spec, v);
    },
    onPointerMove: (e) => {
      if (grab.current === null) return;
      set(valueAt(spec, toX(e.clientX) - grab.current));
    },
    onPointerUp: release,
    onPointerCancel: release,
  } : undefined;

  const svg = (
    <svg
      ref={svgRef}
      className={`mk-syr-svg mk-syr-svg--${size}`}
      viewBox={`0 0 ${f(L.width)} ${f(L.height)}`}
      width={width}
      height={height}
      role={interactive ? undefined : 'img'}
      aria-label={interactive ? undefined : name}
      aria-hidden={interactive ? true : undefined}
      focusable="false"
      data-testid="syringe-drawing"
      data-value={v}
      data-syringe={spec.id}
    >
      <SyringeArt spec={spec} value={v} handleProps={handleProps} />
    </svg>
  );

  if (!interactive) {
    return <div className={`mk-syr mk-syr--${size} mk-syr--${spec.kind}`} data-testid={testId}>{svg}</div>;
  }

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    const n = nudge(spec, v, e.key, e.shiftKey);
    if (n === null) return;
    e.preventDefault();
    set(n);
  };

  return (
    <div className={`mk-syr mk-syr--live mk-syr--${size} mk-syr--${spec.kind}`} data-testid={testId} role="group" aria-label={name}>
      <output className="mk-syr-reading" htmlFor={rangeId} aria-live="polite" data-testid="syringe-reading">{readingText(spec, v)}</output>
      <div className="mk-syr-frame">{svg}</div>
      <Magnifier spec={spec} value={v} />
      <div className="mk-syr-controls">
        <button type="button" className="mk-syr-btn" aria-label="Push in one mark" data-testid="syringe-minus" disabled={v <= 0} onClick={() => set(step(spec, v, -1))}>
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path className="mk-syr-btn-icon" d="M6 12h12" /></svg>
        </button>
        <input
          id={rangeId}
          className="mk-syr-range"
          type="range"
          min={0}
          max={spec.capacity}
          step={spec.step}
          value={v}
          aria-label="Plunger"
          aria-valuetext={readingText(spec, v)}
          data-testid="syringe-range"
          onKeyDown={onKey}
          onChange={(e) => set(Number(e.target.value))}
        />
        <button type="button" className="mk-syr-btn" aria-label="Pull back one mark" data-testid="syringe-plus" disabled={v >= spec.capacity} onClick={() => set(step(spec, v, 1))}>
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path className="mk-syr-btn-icon" d="M6 12h12M12 6v12" /></svg>
        </button>
      </div>
    </div>
  );
}

export default Syringe;
