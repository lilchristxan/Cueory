import { useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { SITE_NAMES, SITE_PLACE, baseOf, screenSide, sideOf, sitesInView } from '../../lib/medkit/sites';
import type { BodyView, SiteId } from '../../lib/medkit/types';

/*
 * The body map: an original drawing of an adult in the anatomical position, with a target over each injection site.
 * All geometry is in "dx" units: the horizontal distance from the middle of the figure, for the viewer's right half.
 * The left half is the same drawing mirrored.
 */

const W = 400;
const H = 780;
const CX = 200;

interface Geo {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  /** Hit area in dx and y: from dx x0 for w, from y0 for h. */
  hit: [number, number, number, number];
  /** The leader line goes from `from` to `to`, and the label text starts at `to`. */
  from: [number, number];
  to: [number, number];
  lines: string[];
}

// Hit areas are as roomy as the neighbours allow (56 units is 44 CSS pixels on a phone) and never overlap another site's.
const FRONT: Record<string, Geo> = {
  deltoid: { cx: 82, cy: 172, rx: 13, ry: 28, hit: [56, 140, 56, 62], from: [91, 192], to: [112, 218], lines: ['deltoid'] },
  abdomen: { cx: 24, cy: 266, rx: 20, ry: 30, hit: [2, 236, 56, 56], from: [43, 262], to: [116, 262], lines: ['abdomen'] },
  'ventrogluteal': { cx: 58, cy: 314, rx: 11, ry: 20, hit: [30, 292, 56, 56], from: [68, 314], to: [114, 318], lines: ['ventro-', 'gluteal'] },
  'thigh-front': { cx: 24, cy: 472, rx: 14, ry: 52, hit: [1, 410, 46, 120], from: [26, 524], to: [98, 600], lines: ['front of', 'thigh'] },
  'vastus-lateralis': { cx: 52, cy: 472, rx: 9, ry: 52, hit: [47, 410, 56, 120], from: [57, 508], to: [100, 540], lines: ['vastus', 'lateralis'] },
};

const BACK: Record<string, Geo> = {
  deltoid: { cx: 82, cy: 168, rx: 13, ry: 26, hit: [56, 140, 56, 54], from: [91, 186], to: [112, 214], lines: ['deltoid'] },
  'upper-arm-back': { cx: 92, cy: 242, rx: 11, ry: 32, hit: [56, 194, 56, 90], from: [102, 262], to: [114, 268], lines: ['upper arm', '(back)'] },
  'ventrogluteal': { cx: 58, cy: 314, rx: 11, ry: 20, hit: [30, 292, 56, 56], from: [68, 314], to: [114, 340], lines: ['ventro-', 'gluteal'] },
};

function geoFor(view: BodyView, id: SiteId): Geo {
  return (view === 'front' ? FRONT : BACK)[baseOf(id)];
}

const LABEL_LINE = 12;
const LABEL_PAD = 16;
const EDGE = 4;

/**
 * A tap area over each site's name, so the name is as easy to tap as the spot on the body. Each runs from the start of
 * its text to the edge of the drawing, and neighbours in a column meet halfway, so no two sites' areas overlap.
 */
function labelHits(view: BodyView, sites: SiteId[]): Record<string, [number, number, number, number]> {
  const out: Record<string, [number, number, number, number]> = {};
  for (const side of ['left', 'right'] as const) {
    const column = sites
      .filter((id) => screenSide(view, id) === side)
      .map((id) => {
        const geo = geoFor(view, id);
        return { id, dx: geo.to[0], top: geo.to[1] - LABEL_LINE, bottom: geo.to[1] + geo.lines.length * LABEL_LINE + 5 };
      })
      .sort((a, b) => a.top - b.top);
    column.forEach((row, i) => {
      const prev = column[i - 1];
      const next = column[i + 1];
      const y0 = Math.max(row.top - LABEL_PAD, prev ? (prev.bottom + row.top) / 2 : 0);
      const y1 = Math.min(row.bottom + LABEL_PAD, next ? (row.bottom + next.top) / 2 : H);
      const x = side === 'right' ? CX + row.dx : EDGE;
      const w = side === 'right' ? W - EDGE - x : CX - row.dx - EDGE;
      out[row.id] = [x, y0, w, y1 - y0];
    });
  }
  return out;
}

/* ---- the figure ---- */

const TORSO_LEG =
  'M0 98 L18 100 C20 112 26 122 44 128 C60 132 70 140 70 154 C68 190 58 232 50 262 C46 296 62 328 66 360 C68 410 66 460 60 520 C56 545 50 560 48 575 C48 600 52 625 50 650 C46 675 36 690 34 705 L36 722 C46 726 56 732 56 740 L12 740 C12 724 14 710 16 696 C14 660 12 620 10 580 C8 540 6 480 6 440 C6 420 4 405 0 394 Z';
const ARM =
  'M62 140 C80 130 94 142 98 164 C104 200 108 250 108 282 C112 322 122 362 126 392 C132 410 138 436 138 456 C138 476 130 490 122 492 C114 494 110 484 110 470 L108 452 C106 430 104 410 100 396 C92 360 84 322 78 284 C76 250 70 210 66 176 C64 160 62 150 62 140 Z';
const THUMB = 'M128 410 C136 414 142 430 144 446 C144 452 138 452 136 446 C132 436 126 426 124 418 Z';
const BRIEF_FRONT = 'M0 328 L62 320 C66 336 68 352 66 368 L32 414 C20 412 8 404 0 396 Z';
const BRIEF_BACK = 'M0 326 L62 318 C68 336 70 356 68 374 C60 392 40 408 20 410 C10 408 4 402 0 398 Z';

function Figure({ view, uid }: { view: BodyView; uid: string }) {
  const g = (n: string) => `url(#${uid}${n})`;
  const front = view === 'front';
  return (
    <g aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}torso`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" className="mk-body-stop-hi" />
          <stop offset="0.55" className="mk-body-stop-mid" />
          <stop offset="1" className="mk-body-stop-lo" />
        </linearGradient>
        <linearGradient id={`${uid}arm`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" className="mk-body-stop-mid" />
          <stop offset="0.35" className="mk-body-stop-hi" />
          <stop offset="1" className="mk-body-stop-lo" />
        </linearGradient>
        <linearGradient id={`${uid}head`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" className="mk-body-stop-lo" />
          <stop offset="0.35" className="mk-body-stop-hi" />
          <stop offset="1" className="mk-body-stop-lo" />
        </linearGradient>
        <linearGradient id={`${uid}brief`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" className="mk-body-stop-brief-hi" />
          <stop offset="1" className="mk-body-stop-brief-lo" />
        </linearGradient>
        <radialGradient id={`${uid}soft`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" className="mk-body-stop-form" />
          <stop offset="1" className="mk-body-stop-form-clear" />
        </radialGradient>
        <radialGradient id={`${uid}glow`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" className="mk-body-stop-glow" />
          <stop offset="1" className="mk-body-stop-glow-clear" />
        </radialGradient>
        <clipPath id={`${uid}clip`}>
          <path d={TORSO_LEG} />
          <path d={ARM} />
        </clipPath>
      </defs>

      <ellipse cx={CX} cy="746" rx="92" ry="9" className="mk-body-floor" />

      {[1, -1].map((s) => (
        <g key={s} transform={`translate(${CX} 0) scale(${s} 1)`}>
          <path d={TORSO_LEG} fill={g('torso')} className="mk-body-skin" />
          <path d={ARM} fill={g('arm')} className="mk-body-skin" />
          <path d={THUMB} fill={g('arm')} className="mk-body-skin" />
          <g clipPath={g('clip')}>
            {front ? (
              <>
                <ellipse cx="34" cy="168" rx="26" ry="20" fill={g('soft')} className="mk-body-form-a" />
                <ellipse cx="22" cy="214" rx="24" ry="30" fill={g('soft')} className="mk-body-form-b" />
                <ellipse cx="86" cy="212" rx="14" ry="40" fill={g('glow')} />
                <ellipse cx="30" cy="470" rx="22" ry="62" fill={g('glow')} />
                <ellipse cx="34" cy="574" rx="14" ry="16" fill={g('soft')} className="mk-body-form-b" />
                <ellipse cx="34" cy="636" rx="12" ry="40" fill={g('glow')} />
                <ellipse cx="9" cy="470" rx="6" ry="70" fill={g('soft')} className="mk-body-form-b" />
              </>
            ) : (
              <>
                <ellipse cx="34" cy="176" rx="30" ry="34" fill={g('soft')} className="mk-body-form-b" />
                <ellipse cx="26" cy="360" rx="28" ry="34" fill={g('glow')} />
                <ellipse cx="86" cy="236" rx="12" ry="42" fill={g('glow')} />
                <ellipse cx="34" cy="470" rx="22" ry="62" fill={g('glow')} />
                <ellipse cx="32" cy="560" rx="14" ry="14" fill={g('soft')} className="mk-body-form-b" />
                <ellipse cx="32" cy="630" rx="14" ry="38" fill={g('glow')} />
                <ellipse cx="9" cy="470" rx="6" ry="70" fill={g('soft')} className="mk-body-form-b" />
              </>
            )}
          </g>
          {/* anatomy lines, drawn once per half */}
          {front ? (
            <>
              <path d="M16 112 C28 120 40 122 52 124" className="mk-body-line" />
              <path d="M10 150 C24 158 40 158 54 152" className="mk-body-line" />
              <path d="M8 176 C20 184 34 184 46 178" className="mk-body-line mk-body-line-soft" />
              <path d="M40 200 C42 220 44 240 46 256" className="mk-body-line mk-body-line-soft" />
              <path d="M4 288 C16 292 26 292 36 288" className="mk-body-line mk-body-line-soft" />
              <path d="M4 312 C20 318 38 316 54 308" className="mk-body-line mk-body-line-soft" />
              <path d="M6 330 C20 322 34 316 48 312" className="mk-body-line mk-body-line-soft" />
              <path d="M30 562 C40 556 50 560 54 570" className="mk-body-line" />
              <path d="M70 156 C84 150 92 166 98 190" className="mk-body-line mk-body-line-soft" />
            </>
          ) : (
            <>
              <path d="M10 110 C16 124 24 134 40 140" className="mk-body-line mk-body-line-soft" />
              <path d="M22 150 C30 170 40 190 46 214" className="mk-body-line" />
              <path d="M26 142 C40 144 50 148 58 156" className="mk-body-line mk-body-line-soft" />
              <path d="M16 252 C30 260 42 264 52 262" className="mk-body-line mk-body-line-soft" />
              <path d="M2 412 C16 420 32 424 44 420" className="mk-body-line" />
              <path d="M30 554 C38 560 48 560 54 552" className="mk-body-line mk-body-line-soft" />
              <path d="M30 636 C38 660 36 676 34 690" className="mk-body-line mk-body-line-soft" />
            </>
          )}
          <path d={front ? BRIEF_FRONT : BRIEF_BACK} fill={g('brief')} className="mk-body-brief" />
          <path d={front ? 'M2 336 L58 328' : 'M2 334 L60 326'} className="mk-body-brief-seam" />
        </g>
      ))}

      {/* the middle line */}
      {front ? (
        <>
          <path d={`M${CX} 130 L${CX} 330`} className="mk-body-line mk-body-line-soft" />
          <ellipse cx={CX} cy="284" rx="3" ry="4" className="mk-body-navel" />
        </>
      ) : (
        <path d={`M${CX} 112 C${CX + 2} 200 ${CX - 2} 280 ${CX} 330 M${CX} 330 C${CX - 1} 360 ${CX + 1} 386 ${CX} 408`} className="mk-body-spine" />
      )}

      {/* head and neck: no features */}
      <path d={`M${CX - 17} 96 L${CX + 17} 96 L${CX + 20} 108 L${CX - 20} 108 Z`} fill={g('head')} className="mk-body-skin" />
      <ellipse cx={CX} cy="54" rx="31" ry="45" fill={g('head')} className="mk-body-skin" />
      <ellipse cx={CX - 8} cy="38" rx="14" ry="20" fill={g('glow')} />
    </g>
  );
}

/* ---- the targets ---- */

function Target(props: {
  id: SiteId;
  view: BodyView;
  selected: boolean;
  focusable: boolean;
  registerRef: (el: SVGGElement | null) => void;
  onPick: () => void;
  onKey: (e: KeyboardEvent<SVGGElement>) => void;
  labelHit: [number, number, number, number];
  testId: string;
}) {
  const { id, view, selected } = props;
  const geo = geoFor(view, id);
  const sign = screenSide(view, id) === 'right' ? 1 : -1;
  const px = (dx: number) => CX + sign * dx;
  const [hx, hy, hw, hh] = geo.hit;
  const rectX = sign === 1 ? CX + hx : CX - hx - hw;
  const anchor = sign === 1 ? 'start' : 'end';
  const side = sideOf(id) === 'left' ? 'Left' : 'Right';
  const lines = [side, ...geo.lines];
  const cx = px(geo.cx);
  return (
    <g
      ref={props.registerRef}
      role="radio"
      aria-checked={selected}
      aria-label={`${SITE_NAMES[id]}. ${SITE_PLACE[id]}`}
      tabIndex={props.focusable ? 0 : -1}
      data-testid={props.testId}
      data-site={id}
      className={`mk-body-target${selected ? ' is-selected' : ''}`}
      onClick={props.onPick}
      onKeyDown={props.onKey}
    >
      <rect x={rectX} y={hy} width={hw} height={hh} rx="8" className="mk-body-hit" />
      <rect x={props.labelHit[0]} y={props.labelHit[1]} width={props.labelHit[2]} height={props.labelHit[3]} rx="8" className="mk-body-hit mk-body-label-hit" />
      <rect x={rectX} y={hy} width={hw} height={hh} rx="8" className="mk-body-focus" />
      <ellipse cx={cx} cy={geo.cy} rx={geo.rx} ry={geo.ry} className="mk-body-halo" />
      <ellipse cx={cx} cy={geo.cy} rx={geo.rx} ry={geo.ry} className="mk-body-area" />
      <line x1={px(geo.from[0])} y1={geo.from[1]} x2={px(geo.to[0]) - sign * 3} y2={geo.to[1] - 4} className="mk-body-leader" />
      <text x={px(geo.to[0])} y={geo.to[1]} textAnchor={anchor} className="mk-body-label">
        {lines.map((t, i) => (
          <tspan key={t + i} x={px(geo.to[0])} dy={i === 0 ? 0 : 12} className={i === 0 ? 'mk-body-label-side' : undefined}>
            {t}
          </tspan>
        ))}
      </text>
      {selected && (
        <g className="mk-body-tick" aria-hidden="true">
          <circle cx={cx} cy={geo.cy} r="9" className="mk-body-tick-disc" />
          <path d={`M${cx - 4.5} ${geo.cy} L${cx - 1} ${geo.cy + 3.6} L${cx + 5} ${geo.cy - 3.8}`} className="mk-body-tick-mark" />
        </g>
      )}
    </g>
  );
}

export function BodyMap(props: {
  view: BodyView;
  selected?: SiteId | null;
  onSelect?: (site: SiteId) => void;
  sites?: SiteId[];
  testId?: string;
}) {
  const { view, selected = null, onSelect } = props;
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const sites = props.sites ?? sitesInView(view);
  const refs = useRef<Record<string, SVGGElement | null>>({});
  const [focusId, setFocusId] = useState<SiteId | null>(null);
  const tabId: SiteId | null = selected && sites.includes(selected) ? selected : focusId && sites.includes(focusId) ? focusId : sites[0] ?? null;

  const labelAreas = labelHits(view, sites);

  const pick = (id: SiteId) => onSelect?.(id);
  const move = (from: SiteId, step: number) => {
    const i = sites.indexOf(from);
    const next = sites[(i + step + sites.length) % sites.length];
    setFocusId(next);
    refs.current[next]?.focus();
  };
  const keyHandler = (id: SiteId) => (e: KeyboardEvent<SVGGElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      pick(id);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      move(id, 1);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      move(id, -1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      move(sites[sites.length - 1], 1);
    } else if (e.key === 'End') {
      e.preventDefault();
      move(sites[0], -1);
    }
  };

  const caption = view === 'front' ? 'Front view' : 'Back view';
  const markerY = 124;
  return (
    <figure className="mk-body" data-testid={props.testId ?? 'body-map'} data-view={view}>
      <svg viewBox={`0 0 ${W} ${H}`} className="mk-body-svg" role="group" aria-label={caption}>
        <Figure view={view} uid={uid} />
        {/* radiograph-style side markers: the patient's own sides */}
        <text x={CX - 104} y={markerY} textAnchor="middle" className="mk-body-marker" aria-hidden="true">
          {view === 'front' ? 'R' : 'L'}
        </text>
        <text x={CX + 104} y={markerY} textAnchor="middle" className="mk-body-marker" aria-hidden="true">
          {view === 'front' ? 'L' : 'R'}
        </text>
        <g role="radiogroup" aria-label="Injection site">
          {sites.map((id) => (
            <Target
              key={id}
              id={id}
              view={view}
              selected={selected === id}
              focusable={tabId === id}
              registerRef={(el) => {
                refs.current[id] = el;
              }}
              onPick={() => pick(id)}
              onKey={keyHandler(id)}
              labelHit={labelAreas[id]!}
              testId={`site-target-${id}`}
            />
          ))}
        </g>
      </svg>
      <figcaption className="mk-body-caption">{caption}</figcaption>
    </figure>
  );
}

export default BodyMap;
