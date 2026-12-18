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
  deltoid: { cx: 86, cy: 168, rx: 10, ry: 17, hit: [62, 140, 48, 56], from: [95, 180], to: [112, 210], lines: ['deltoid'] },
  abdomen: { cx: 30, cy: 300, rx: 11, ry: 18, hit: [12, 272, 38, 58], from: [41, 296], to: [114, 262], lines: ['abdomen'] },
  'ventrogluteal': { cx: 66, cy: 348, rx: 9, ry: 16, hit: [50, 324, 46, 50], from: [75, 344], to: [124, 330], lines: ['ventro-', 'gluteal'] },
  'thigh-front': { cx: 34, cy: 465, rx: 12, ry: 27, hit: [14, 428, 34, 76], from: [38, 491], to: [80, 600], lines: ['front of', 'thigh'] },
  'vastus-lateralis': { cx: 61, cy: 465, rx: 7, ry: 26, hit: [48, 428, 40, 76], from: [64, 488], to: [100, 522], lines: ['vastus', 'lateralis'] },
};

const BACK: Record<string, Geo> = {
  deltoid: { cx: 86, cy: 166, rx: 10, ry: 17, hit: [62, 138, 48, 50], from: [95, 172], to: [114, 178], lines: ['deltoid'] },
  'upper-arm-back': { cx: 82, cy: 240, rx: 11, ry: 24, hit: [58, 198, 50, 76], from: [93, 246], to: [114, 250], lines: ['upper arm', '(back)'] },
  'ventrogluteal': { cx: 66, cy: 348, rx: 9, ry: 16, hit: [46, 322, 50, 52], from: [75, 344], to: [124, 334], lines: ['ventro-', 'gluteal'] },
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

/*
 * Each part is drawn for the viewer's right half (dx from the middle) and mirrored. Shapes that meet the middle line
 * are open paths: the outline is stroked along the open edge only, and `+ 'Z'` closes them for the fill and the clip.
 */
const HEAD = 'M0 9C19 9 31 22 31 44C31 58 31 68 29 78C27 90 20 99 10 104C6 106 3 106 0 106';
const EAR = 'M29 54C35 49 38 54 37 62C36 70 34 77 29 79Z';
const HAIR_FRONT = 'M0 6C20 6 33 18 33 40C33 47 32 52 31 56C30 48 28 41 24 35C17 29 9 27 0 27Z';
const HAIR_BACK = 'M0 6C20 6 33 19 33 42C33 56 32 64 30 70C27 78 20 84 12 86C8 87 4 88 0 88Z';
/** The torso and leg. The shoulder under the arm is left out of the edge shading, so the arm meets the chest softly. */
const NECK = 'M0 90L20 90C21 102 22 110 25 117C36 125 56 127 72 131';
const SIDE_LEG =
  'C64 205 64 235 60 258C57 272 56 282 58 296C61 314 68 330 71 350C74 368 76 380 75 396C74 430 72 456 68 482C65 506 60 524 56 540C54 552 55 562 57 576C59 600 56 630 50 660C46 680 42 692 42 702C44 712 50 724 52 734C52 740 48 742 42 742L22 742C18 742 16 738 17 730C18 718 20 708 21 700C18 680 11 640 9 606C8 586 11 570 13 560C14 550 11 540 9 530C6 510 4 470 4 440C4 420 3 406 0 400';
const BODY = `${NECK}C80 133 84 138 84 146C84 160 70 170 66 182${SIDE_LEG}`;
const BODY_SHADE = `${NECK}M66 182${SIDE_LEG}`;
const ARM =
  'M60 133C76 126 92 132 96 150C99 166 98 184 95 200C94 216 96 244 97 264C98 276 98 284 99 292C104 302 107 316 108 332C110 352 114 376 116 394C120 400 125 408 128 418C130 426 131 436 129 443C127 447 123 446 122 441C121 434 119 428 117 425L118 464Q117 472 112 470Q109 478 104 474Q100 476 97 470Q92 468 90 460C89 450 89 440 90 432C90 420 91 408 93 396C90 376 82 350 77 328C74 312 71 300 70 290C68 270 66 246 66 222C66 206 66 192 64 182';
const ARM_FILL = `${ARM}C62 166 62 148 60 133Z`;
const SHORTS = 'M0 338C24 337 50 334 70 330C74 350 77 372 77 396C77 408 76 418 75 428C56 433 30 432 5 423C5 414 3 406 0 402Z';
const HAND_LINES = 'M111 446L111.5 468M104 448L104 472M97 445L97 466M95 398C102 400 110 400 116 397';

/** A soft ellipse: cx, cy, rx, ry and an optional turn in degrees. */
type Blob = [number, number, number, number, number?];
/** Shading for one part: highlights, shadow blobs, thin creases and broad shading bands, all blurred together. */
interface Shade {
  hl: Blob[];
  sh?: Blob[];
  cr?: string;
  bd?: string;
}

const SHADE: Record<BodyView, { body: Shade; arm: Shade; head: Shade; shorts: Shade; lines: string; armLines: string }> = {
  front: {
    body: {
      hl: [[12, 116, 9, 10], [40, 131, 30, 3.5, 3], [30, 166, 24, 17, -8], [16, 236, 13, 26], [18, 290, 14, 22], [56, 326, 7, 10], [40, 470, 14, 46], [63, 462, 7, 34], [17, 512, 9, 16, -10], [33, 538, 10, 12], [16, 606, 6, 26], [46, 602, 6, 30], [30, 632, 3, 50], [33, 722, 9, 9]],
      sh: [[0, 108, 24, 8], [0, 132, 6, 5], [34, 558, 9, 5]],
      cr: 'M24 96C18 110 12 122 8 130M14 139C30 137 48 141 64 140M3 200C20 208 44 206 62 188M30 206C28 240 27 280 26 318M10 208C26 214 42 226 56 246M0 204L0 292M56 430C54 460 50 495 44 520M26 430C22 460 16 490 12 522M22 548C26 560 30 566 34 568M46 548C42 560 38 566 34 568',
      bd: 'M58 228C52 260 52 290 60 320M44 580C47 620 44 660 38 690',
    },
    arm: {
      hl: [[82, 160, 12, 19], [80, 238, 9, 24], [99, 322, 6, 18, -8], [80, 322, 6, 16, -6], [112, 414, 5, 9, -15], [104, 452, 9, 12]],
      sh: [[84, 292, 6, 5], [104, 420, 6, 7]],
      cr: 'M66 138C66 156 68 174 70 192M70 194C78 201 88 205 95 202M90 214C90 240 90 262 92 282M90 300C92 330 98 360 104 390',
    },
    head: {
      hl: [[10, 34, 14, 10], [2, 66, 3, 11], [20, 72, 7, 6], [4, 97, 6, 4]],
      sh: [[15, 57, 9, 5], [3, 78, 6, 3], [3, 91, 6, 2.5]],
    },
    shorts: { hl: [[40, 384, 22, 32]], cr: 'M0 400C4 404 6 412 6 422M8 408C18 400 28 397 40 397' },
    lines: 'M25 735L26 742M30 736L30 742M35 736L35 742M40 735L40 742M45 732L46 740',
    armLines: `${HAND_LINES}M92 436C100 438 110 438 117 434`,
  },
  back: {
    body: {
      hl: [[12, 128, 10, 10], [54, 150, 12, 8, -15], [44, 192, 18, 26, -10], [30, 300, 14, 26], [58, 248, 8, 30], [12, 292, 8, 34], [22, 470, 10, 40], [52, 465, 10, 40], [20, 598, 10, 28], [46, 590, 9, 24], [31, 684, 3, 22], [31, 728, 11, 12]],
      sh: [[33, 540, 11, 7], [0, 96, 18, 8], [22, 200, 6, 26], [0, 320, 6, 18]],
      cr: 'M24 160C22 185 24 210 34 230M30 166C46 158 62 150 76 142M36 232C44 256 50 280 56 300M8 258C16 230 26 196 40 168M36 432C36 470 34 500 34 520M33 570C33 590 32 610 30 630M12 630C18 650 24 660 26 670M54 625C48 645 40 660 36 670',
      bd: 'M60 200C56 240 54 270 56 300M0 112L0 334',
    },
    arm: {
      hl: [[84, 160, 12, 19], [78, 236, 10, 26], [84, 290, 5, 6], [92, 330, 8, 22, -8], [104, 440, 9, 16]],
      sh: [[80, 272, 7, 6]],
      cr: 'M66 196C74 204 86 208 95 200M70 214C70 240 72 262 74 278M88 300C90 330 96 360 104 390',
    },
    head: { hl: [] },
    shorts: { hl: [[36, 374, 24, 28]], sh: [[68, 372, 5, 14], [0, 380, 8, 30], [34, 420, 28, 7]], cr: 'M0 340L0 404M4 414C20 420 42 420 62 410' },
    lines: 'M20 538C28 542 40 542 50 538',
    armLines: `${HAND_LINES}M93 437C100 435 110 435 117 433`,
  },
};

function Shading({ d, s, clip, uid, cloth = false }: { d: string; s: Shade; clip: string; uid: string; cloth?: boolean }) {
  const t = cloth ? 'cloth' : 'skin';
  const blob = (e: Blob, i: number, kind: 'glow' | 'soft') => (
    <ellipse key={kind + i} cx={e[0]} cy={e[1]} rx={e[2]} ry={e[3]} transform={e[4] ? `rotate(${e[4]} ${e[0]} ${e[1]})` : undefined} fill={`url(#${uid}${t}${kind})`} />
  );
  return (
    <g clipPath={`url(#${uid}${clip})`}>
      <g filter={`url(#${uid}blur)`}>
        <path d={d} className={`mk-body-rimshade mk-body-${t}-rimshade`} />
        {s.bd && <path d={s.bd} className={`mk-body-band mk-body-${t}-crease`} />}
        {s.cr && <path d={s.cr} className={`mk-body-crease mk-body-${t}-crease`} />}
        {s.sh?.map((e, i) => blob(e, i, 'soft'))}
        {s.hl.map((e, i) => blob(e, i, 'glow'))}
      </g>
    </g>
  );
}

function Figure({ view, uid }: { view: BodyView; uid: string }) {
  const front = view === 'front';
  const sh = SHADE[view];
  const radial = (id: string, inner: string, outer: string) => (
    <radialGradient id={`${uid}${id}`} cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" className={inner} />
      <stop offset="1" className={outer} />
    </radialGradient>
  );
  return (
    <g aria-hidden="true">
      <defs>
        {radial('skinglow', 'mk-body-stop-glow', 'mk-body-stop-glow-clear')}
        {radial('skinsoft', 'mk-body-stop-form', 'mk-body-stop-form-clear')}
        {radial('clothglow', 'mk-body-stop-cloth-glow', 'mk-body-stop-cloth-clear')}
        {radial('clothsoft', 'mk-body-stop-cloth-form', 'mk-body-stop-cloth-form-clear')}
        {radial('floor', 'mk-body-stop-floor', 'mk-body-stop-floor-clear')}
        <linearGradient id={`${uid}hair`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" className="mk-body-stop-hair-hi" />
          <stop offset="1" className="mk-body-stop-hair" />
        </linearGradient>
        <filter id={`${uid}blur`} x="-10%" y="-5%" width="120%" height="110%">
          <feGaussianBlur stdDeviation="3" />
        </filter>
        <clipPath id={`${uid}b`}>
          <path d={`${BODY}Z`} />
        </clipPath>
        <clipPath id={`${uid}a`}>
          <path d={ARM_FILL} />
        </clipPath>
        <clipPath id={`${uid}h`}>
          <path d={`${HEAD}Z`} />
        </clipPath>
        <clipPath id={`${uid}s`}>
          <path d={SHORTS} />
        </clipPath>
      </defs>

      <ellipse cx={CX} cy="742" rx="96" ry="12" fill={`url(#${uid}floor)`} />

      {[1, -1].map((m) => (
        <g key={m} transform={`translate(${CX} 0) scale(${m} 1)`}>
          <path d={`${BODY}Z`} className="mk-body-skin" />
          <Shading d={BODY_SHADE} s={sh.body} clip="b" uid={uid} />
          <path d={sh.lines} className="mk-body-line" />
          <path d={BODY} className="mk-body-outline" />
          <path d={SHORTS} className="mk-body-shorts" />
          <Shading d={SHORTS} s={sh.shorts} clip="s" uid={uid} cloth />
          <path d={front ? 'M0 346C24 345 50 342 71 338' : 'M0 346C24 345 50 342 71 338M0 346L0 404'} className="mk-body-seam" />
          <path d={ARM_FILL} className="mk-body-skin" />
          <Shading d={ARM} s={sh.arm} clip="a" uid={uid} />
          <path d={sh.armLines} className="mk-body-line" />
          <path d={ARM} className="mk-body-outline" />
          {front && <path d={EAR} className="mk-body-skin mk-body-outline-fill" />}
          <path d={`${HEAD}Z`} className="mk-body-skin" />
          <Shading d={HEAD} s={sh.head} clip="h" uid={uid} />
          <path d={HEAD} className="mk-body-outline" />
          <path d={front ? HAIR_FRONT : HAIR_BACK} fill={`url(#${uid}hair)`} />
          {front ? (
            <>
              <path d="M8 50C12 48 18 48 23 50" className="mk-body-brow" />
              <path d="M10 58C13 60.5 18 60.5 21 58M5 62C6 67 7 71 7.5 74M2.5 77.5C4.5 78.5 6.5 77.5 7.5 75.5M0 86.5C3 87 6 86.5 9 85.5" className="mk-body-face" />
            </>
          ) : (
            <>
              <path d="M4 14C14 30 18 56 16 82M14 12C24 30 28 54 26 76M1 30C6 50 6 70 4 86" className="mk-body-strand" />
              <path d={EAR} className="mk-body-skin mk-body-outline-fill" />
            </>
          )}
        </g>
      ))}

      {front && <ellipse cx={CX} cy="300" rx="2.6" ry="3.6" className="mk-body-navel" />}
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
