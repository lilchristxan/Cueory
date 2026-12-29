/** A vial, pharmacy bottle or blister card with its drug label printed on it. Practice only. */
import { useId } from 'react';
import { CONTAINER_NAMES, EM, fitText, labelSpoken, splitMarks, textWidth, vialPicture, VIAL_PHOTO } from '../../lib/medkit/labels';
import type { DrugLabelData } from '../../lib/medkit/types';
import { Barcode, BoxedTag, FitText } from './DrugLabel';

/** The wrapped label, drawn in its own 300 × 480 space; `edge` adds a faint printed rim. */
function CompactLabel({ label, x, y, w, h }: { label: DrugLabelData; x: number; y: number; w: number; h: number }) {
  const W = 300;
  const marks = splitMarks(label.marks);
  const st = fitText(label.strength, 248, 46, 10, EM.bold);
  const boxW = Math.min(272, textWidth(label.strength, st.size, EM.bold) + 24);
  const tags = marks.boxed.slice(0, 1);
  return (
    <svg x={x} y={y} width={w} height={h} viewBox="0 0 300 480" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <rect className="mk-lb-paper mk-vial-paper" x="0" y="0" width={W} height="480" />
      <rect className="mk-lb-band" x="0" y="0" width={W} height="54" />
      <text className="mk-lb-ndc mk-lb-onband" x="14" y="35" fontSize="15">NDC {label.ndc}</text>
      {label.marks.includes('rx-only') ? <text className="mk-lb-rx mk-lb-onband" x={W - 14} y="35" fontSize="15" textAnchor="end">Rx only</text> : null}
      <FitText className="mk-lb-name" text={label.generic} x={14} y={120} width={272} max={64} min={14} em={EM.cond} />
      <FitText className="mk-lb-form" text={label.form} x={14} y={154} width={272} max={22} min={9} em={EM.regular} />
      <rect className="mk-lb-band" x="14" y="170" width={boxW} height="58" rx="4" />
      <text className="mk-lb-strength" x={14 + boxW / 2} y={199 + st.size * 0.36} fontSize={st.size} textAnchor="middle"
        textLength={st.squeeze ? boxW - 28 : undefined} lengthAdjust={st.squeeze ? 'spacingAndGlyphs' : undefined}>{label.strength}</text>
      {label.strengthNote ? <FitText className="mk-lb-note" text={label.strengthNote} x={14} y={252} width={272} max={17} min={8} em={EM.regular} /> : null}
      <FitText className="mk-lb-route" text={label.route} x={14} y={284} width={272} max={18} min={8} em={EM.bold} />
      {tags.map((t) => (<BoxedTag key={t} text={t} x={14} y={298} maxWidth={272} size={15} />))}
      <line className="mk-lb-rule" x1="14" y1="344" x2={W - 14} y2="344" />
      <FitText className="mk-lb-contents" text={label.contents} x={14} y={372} width={272} max={17} min={8} em={EM.bold} />
      <text className="mk-lb-mono mk-lb-ink" x="14" y="404" fontSize="14">LOT {label.lot}</text>
      <text className="mk-lb-mono mk-lb-ink mk-lb-strong" x="14" y="426" fontSize="14">EXP {label.exp}</text>
      <Barcode ndc={label.ndc} x={176} y={388} width={110} height={34} digits={false} />
      <text className="mk-lb-practice" x={W / 2} y="464" fontSize="12" textAnchor="middle">Practice label. Not a real drug.</text>
    </svg>
  );
}

/** Soft left-to-right cylinder shading laid over a wrapped label so it reads as curved. */
function Curve({ id }: { id: string }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" className="mk-vial-s-edge" />
      <stop offset="0.12" className="mk-vial-s-mid" />
      <stop offset="0.26" className="mk-vial-s-shine" />
      <stop offset="0.36" className="mk-vial-s-clear" />
      <stop offset="0.78" className="mk-vial-s-clear" />
      <stop offset="0.92" className="mk-vial-s-mid" />
      <stop offset="1" className="mk-vial-s-edge" />
    </linearGradient>
  );
}

function Vial({ label }: { label: DrugLabelData }) {
  const id = useId();
  const L = VIAL_PHOTO.label;
  const inset = 6;
  return (
    <svg viewBox={`0 0 ${VIAL_PHOTO.w} ${VIAL_PHOTO.h}`} className="mk-med-svg" aria-hidden="true" focusable="false">
      <defs>
        <Curve id={`${id}-c`} />
        <clipPath id={`${id}-k`}><rect x={L.x + inset} y={L.y + inset} width={L.w - inset * 2} height={L.h - inset * 2} rx="10" /></clipPath>
      </defs>
      <image href={vialPicture(label.band)} x="0" y="0" width={VIAL_PHOTO.w} height={VIAL_PHOTO.h} />
      <g clipPath={`url(#${id}-k)`}>
        <CompactLabel label={label} x={L.x + inset} y={L.y + inset} w={L.w - inset * 2} h={L.h - inset * 2} />
        <rect className="mk-vial-shade" x={L.x} y={L.y} width={L.w} height={L.h} fill={`url(#${id}-c)`} />
      </g>
    </svg>
  );
}

function Bottle({ label }: { label: DrugLabelData }) {
  const id = useId();
  const ribs = Array.from({ length: 23 }, (_, i) => 50 + i * 7.3);
  return (
    <svg viewBox="0 0 260 470" className="mk-med-svg" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}-b`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" className="mk-bottle-s-a" />
          <stop offset="0.3" className="mk-bottle-s-b" />
          <stop offset="0.55" className="mk-bottle-s-c" />
          <stop offset="1" className="mk-bottle-s-d" />
        </linearGradient>
        <linearGradient id={`${id}-cap`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" className="mk-bottle-cap-a" />
          <stop offset="0.35" className="mk-bottle-cap-b" />
          <stop offset="1" className="mk-bottle-cap-c" />
        </linearGradient>
        <Curve id={`${id}-c`} />
        <radialGradient id={`${id}-sh`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" className="mk-bottle-shadow-a" />
          <stop offset="1" className="mk-bottle-shadow-b" />
        </radialGradient>
      </defs>
      <ellipse cx="130" cy="452" rx="118" ry="14" fill={`url(#${id}-sh)`} />
      <rect x="62" y="104" width="136" height="24" fill={`url(#${id}-b)`} />
      <path d="M30 150 Q30 126 62 124 L198 124 Q230 126 230 150 L230 432 Q230 448 212 448 L48 448 Q30 448 30 432 Z" fill={`url(#${id}-b)`} className="mk-bottle-body" />
      <rect x="44" y="14" width="172" height="96" rx="10" fill={`url(#${id}-cap)`} className="mk-bottle-cap" />
      {ribs.map((x) => (<line key={x} className="mk-bottle-rib" x1={x} y1="22" x2={x} y2="102" />))}
      <rect className="mk-bottle-lip" x="40" y="100" width="180" height="12" rx="5" />
      <g>
        <CompactLabel label={label} x={38} y={164} w={184} h={268} />
        <rect className="mk-vial-shade" x="38" y="164" width="184" height="268" fill={`url(#${id}-c)`} />
      </g>
    </svg>
  );
}

function Blister({ label }: { label: DrugLabelData }) {
  const id = useId();
  const cells = [0, 1, 2, 3, 4, 5, 6, 7];
  return (
    <svg viewBox="0 0 440 300" className="mk-med-svg" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}-f`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" className="mk-bottle-foil-a" />
          <stop offset="0.5" className="mk-bottle-foil-b" />
          <stop offset="1" className="mk-bottle-foil-c" />
        </linearGradient>
        <radialGradient id={`${id}-d`} cx="0.35" cy="0.3" r="0.75">
          <stop offset="0" className="mk-bottle-dome-a" />
          <stop offset="0.6" className="mk-bottle-dome-b" />
          <stop offset="1" className="mk-bottle-dome-c" />
        </radialGradient>
      </defs>
      <rect className="mk-lb-paper mk-bottle-card" x="6" y="6" width="428" height="288" rx="12" />
      <CompactLabel label={label} x={14} y={14} w={180} h={272} />
      <rect x="206" y="18" width="216" height="264" rx="8" fill={`url(#${id}-f)`} />
      {cells.map((i) => {
        const cx = 260 + (i % 2) * 108;
        const cy = 52 + Math.floor(i / 2) * 65;
        return (
          <g key={i}>
            <ellipse className="mk-bottle-pocket" cx={cx} cy={cy + 3} rx="40" ry="26" />
            <ellipse cx={cx} cy={cy} rx="38" ry="24" fill={`url(#${id}-d)`} className="mk-bottle-dome" />
            <ellipse className="mk-bottle-pill" cx={cx} cy={cy} rx="24" ry="14" />
          </g>
        );
      })}
    </svg>
  );
}

export function MedContainer(props: { label: DrugLabelData; size?: 'sm' | 'md' | 'lg'; testId?: string }) {
  const { label } = props;
  const kind = label.container;
  return (
    <div className={`mk-med mk-med--${kind} mk-med--${props.size ?? 'md'} mk-band-${label.band}`} role="img"
      aria-label={`${CONTAINER_NAMES[kind]}: ${labelSpoken(label)}`} data-testid={props.testId}>
      {kind === 'vial' ? <Vial label={label} /> : kind === 'bottle' ? <Bottle label={label} /> : <Blister label={label} />}
    </div>
  );
}

export default MedContainer;
