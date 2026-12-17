/** A flat prescription-product label (carton front panel plus a small-print side panel), drawn as SVG. Practice only. */
import { useId, type ReactNode } from 'react';
import { barcodeBars, eachContains, EM, fieldSpoken, fitText, labelSpoken, splitMarks, textWidth, wrapText } from '../../lib/medkit/labels';
import type { DrugLabelData, LabelField } from '../../lib/medkit/types';

const PICKABLE_FIELDS: readonly LabelField[] = ['drug', 'form', 'strength', 'route', 'exp'];

export const LABEL_W = 700;
export const LABEL_H = 440;
const FRONT = 480;
const PAD = 26;
const SIDE_X = 500;
const SIDE_W = 182;

/** Text that shrinks to fit its box, and is squeezed as a last resort so it can never spill. */
export function FitText(props: { text: string; x: number; y: number; width: number; max: number; min?: number; em?: number; className: string; anchor?: 'start' | 'middle' | 'end' }) {
  const f = fitText(props.text, props.width, props.max, props.min ?? 6, props.em);
  return (
    <text className={props.className} x={props.x} y={props.y} fontSize={f.size} textAnchor={props.anchor}
      textLength={f.squeeze ? props.width : undefined} lengthAdjust={f.squeeze ? 'spacingAndGlyphs' : undefined}>
      {props.text}
    </text>
  );
}

/** A decorative barcode from the NDC (never a real scannable code). */
export function Barcode({ ndc, x, y, width, height, digits = true }: { ndc: string; x: number; y: number; width: number; height: number; digits?: boolean }) {
  const { bars, modules } = barcodeBars(ndc);
  const m = width / modules;
  const nums = ndc.replace(/\D/g, '');
  return (
    <g aria-hidden="true">
      <rect className="mk-lb-paper" x={x - 4} y={y - 4} width={width + 8} height={height + (digits ? 20 : 8)} />
      {bars.map((b) => (<rect key={b.x} className="mk-lb-ink" x={x + b.x * m} y={y} width={b.w * m} height={height} />))}
      {digits ? <text className="mk-lb-mono mk-lb-ink" x={x + width / 2} y={y + height + 13} fontSize="11" textAnchor="middle" textLength={width} lengthAdjust="spacing">{nums}</text> : null}
    </g>
  );
}

/** A ruled tag such as "EXTENDED-RELEASE" or "HIGH ALERT". */
export function BoxedTag({ text, x, y, maxWidth, size }: { text: string; x: number; y: number; maxWidth: number; size: number }) {
  const f = fitText(text, maxWidth - 14, size, 6, EM.caps);
  const w = Math.min(maxWidth, textWidth(text, f.size, EM.caps) + 14);
  const h = f.size + 10;
  return (
    <g>
      <rect className="mk-lb-tagbox" x={x} y={y} width={w} height={h} rx="2" />
      <text className="mk-lb-tag" x={x + w / 2} y={y + h / 2 + f.size * 0.36} fontSize={f.size} textAnchor="middle"
        textLength={f.squeeze ? maxWidth - 14 : undefined} lengthAdjust={f.squeeze ? 'spacingAndGlyphs' : undefined}>{text}</text>
    </g>
  );
}

/** The hit areas for the five pickable parts, in label units. 80 units is 44 px when the label is 390 px wide. */
const HIT: Record<LabelField, { x: number; y: number; w: number; h: number }> = {
  drug: { x: 14, y: 48, w: FRONT - 22, h: 80 },
  form: { x: 14, y: 128, w: FRONT - 22, h: 80 },
  strength: { x: 14, y: 208, w: FRONT - 22, h: 84 },
  route: { x: 14, y: 292, w: 262, h: 80 },
  exp: { x: 276, y: 292, w: FRONT - 284, h: 80 },
};

function Field(props: { field: LabelField; pickable: boolean; picked: boolean; children: ReactNode }) {
  if (!props.pickable) return <g>{props.children}</g>;
  const r = HIT[props.field];
  return (
    <g className={`mk-lb-field${props.picked ? ' is-picked' : ''}`}>
      <rect className="mk-lb-hit" x={r.x} y={r.y} width={r.w} height={r.h} rx="8" />
      {props.children}
      {props.picked ? (
        <g className="mk-lb-tick" aria-hidden="true">
          <circle cx={r.x + r.w - 16} cy={r.y + 16} r="13" />
          <path d={`M${r.x + r.w - 23} ${r.y + 16} l5 5 l9 -10`} />
        </g>
      ) : null}
    </g>
  );
}

export function DrugLabel(props: { label: DrugLabelData; size?: 'sm' | 'md' | 'lg'; pickable?: boolean; picked?: LabelField | null; onPick?: (field: LabelField) => void; testId?: string }) {
  const { label } = props;
  const pickable = props.pickable ?? false;
  const id = useId();
  const swoosh = `${id}-sw`;
  const marks = splitMarks(label.marks);
  const rx = label.marks.includes('rx-only');
  const width = FRONT - PAD * 2;

  const strength = fitText(label.strength, 250, 46, 14, EM.bold);
  const boxW = Math.min(width * 0.62, textWidth(label.strength, strength.size, EM.bold) + 36);
  const tagX = PAD + boxW + 16;
  const tagW = FRONT - PAD - tagX - 30;

  const side: Array<{ text: string; cls: string }> = [];
  for (const l of wrapText(eachContains(label), 30)) side.push({ text: l, cls: 'mk-lb-small' });
  side.push({ text: '', cls: '' });
  for (const m of marks.lines) for (const l of wrapText(m, 28)) side.push({ text: l, cls: 'mk-lb-small mk-lb-strong' });
  if (label.storage) {
    side.push({ text: '', cls: '' });
    for (const l of wrapText(label.storage, 30)) side.push({ text: l, cls: 'mk-lb-small' });
  }
  const routeLines = fitText(label.route, 240, 19, 9, EM.bold).size < 15 ? wrapText(label.route, 24).slice(0, 2) : [label.route];
  const makerLines = wrapText(label.maker, 30);
  const pick = (f: LabelField) => pickable && props.picked === f;

  const size = props.size ?? 'md';
  const svg = (
    <svg className={`mk-label mk-label--${size} mk-band-${label.band}${pickable ? ' is-pickable' : ''}`} viewBox={`0 0 ${LABEL_W} ${LABEL_H}`}
      role={pickable ? undefined : 'img'} aria-hidden={pickable ? true : undefined}
      aria-label={pickable ? undefined : `Drug label: ${labelSpoken(label)}`}
      data-testid={pickable ? undefined : props.testId} focusable="false">
      <defs>
        <linearGradient id={swoosh} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" className="mk-lb-stop-band" />
          <stop offset="0.7" className="mk-lb-stop-tint" />
          <stop offset="1" className="mk-lb-stop-paper" />
        </linearGradient>
      </defs>
      <rect className="mk-lb-paper mk-lb-stock" x="0.5" y="0.5" width={LABEL_W - 1} height={LABEL_H - 1} rx="6" />
      <rect className="mk-lb-band" x="0.5" y="0.5" width="10" height={LABEL_H - 1} />
      <path className="mk-lb-swoosh" d={`M10 ${LABEL_H - 34} C 150 ${LABEL_H - 58}, 330 ${LABEL_H - 20}, ${FRONT} ${LABEL_H - 44} L ${FRONT} ${LABEL_H - 1} L 10 ${LABEL_H - 1} Z`} fill={`url(#${swoosh})`} />
      <line className="mk-lb-fold" x1={FRONT + 8} y1="12" x2={FRONT + 8} y2={LABEL_H - 12} />

      {/* Top row: NDC and Rx only. */}
      <text className="mk-lb-ndc" x={PAD} y="34" fontSize="17">NDC {label.ndc}</text>
      {rx ? <text className="mk-lb-rx" x={FRONT - PAD} y="34" fontSize="17" textAnchor="end">Rx only</text> : null}
      <line className="mk-lb-rule" x1={PAD} y1="46" x2={FRONT - PAD} y2="46" />

      <Field field="drug" pickable={pickable} picked={pick('drug')}>
        <FitText className="mk-lb-name" text={label.generic} x={PAD} y={110} width={width - 30} max={66} min={20} em={EM.cond} />
      </Field>
      <Field field="form" pickable={pickable} picked={pick('form')}>
        <FitText className="mk-lb-form" text={label.form} x={PAD} y={160} width={width - 30} max={28} min={12} em={EM.regular} />
      </Field>
      <Field field="strength" pickable={pickable} picked={pick('strength')}>
        <rect className="mk-lb-band" x={PAD} y="214" width={boxW} height="56" rx="4" />
        <text className="mk-lb-strength" x={PAD + boxW / 2} y={242 + strength.size * 0.36} fontSize={strength.size} textAnchor="middle"
          textLength={strength.squeeze ? boxW - 36 : undefined} lengthAdjust={strength.squeeze ? 'spacingAndGlyphs' : undefined}>{label.strength}</text>
        {label.strengthNote ? <FitText className="mk-lb-note" text={label.strengthNote} x={PAD} y={288} width={boxW} max={16} min={9} em={EM.regular} /> : null}
      </Field>
      {marks.boxed.slice(0, 2).map((t, i) => (<BoxedTag key={t} text={t} x={tagX} y={216 + i * 30} maxWidth={tagW} size={15} />))}

      <Field field="route" pickable={pickable} picked={pick('route')}>
        {routeLines.length === 1
          ? <FitText className="mk-lb-route" text={label.route} x={PAD} y={326} width={240} max={19} min={9} em={EM.bold} />
          : routeLines.map((l, i) => (<FitText key={l} className="mk-lb-route" text={l} x={PAD} y={318 + i * 20} width={240} max={17} min={9} em={EM.bold} />))}
      </Field>
      <Field field="exp" pickable={pickable} picked={pick('exp')}>
        <text className="mk-lb-mono mk-lb-ink" x={FRONT - PAD} y="320" fontSize="15" textAnchor="end">LOT {label.lot}</text>
        <text className="mk-lb-mono mk-lb-ink mk-lb-strong" x={FRONT - PAD} y="342" fontSize="15" textAnchor="end">EXP {label.exp}</text>
      </Field>
      <FitText className="mk-lb-contents" text={label.contents} x={PAD} y={362} width={240} max={17} min={9} em={EM.bold} />

      <text className="mk-lb-practice" x={FRONT / 2} y={LABEL_H - 12} fontSize="12" textAnchor="middle">Practice label. Not a real drug.</text>

      {/* Side panel in small print. */}
      <text className="mk-lb-small mk-lb-strong" x={SIDE_X} y="34" fontSize="12">{label.generic}</text>
      <line className="mk-lb-rule" x1={SIDE_X} y1="46" x2={SIDE_X + SIDE_W} y2="46" />
      {side.slice(0, 16).map((l, i) => (l.text ? <text key={i} className={l.cls} x={SIDE_X} y={68 + i * 15} fontSize="11.5">{l.text}</text> : null))}
      {makerLines.slice(0, 2).map((l, i) => (<text key={l} className="mk-lb-small mk-lb-soft" x={SIDE_X} y={322 + i * 14} fontSize="10.5">{l}</text>))}
      <Barcode ndc={label.ndc} x={SIDE_X + 4} y={354} width={SIDE_W - 8} height={52} />
    </svg>
  );

  if (!pickable) return svg;
  return (
    <div className={`mk-label-wrap mk-label--${size}`} role="group" aria-label={`Drug label: ${labelSpoken(label)}`} data-testid={props.testId}>
      {svg}
      {PICKABLE_FIELDS.map((field) => (
        <button
          key={field}
          type="button"
          className="mk-lb-btn"
          data-field={field}
          aria-pressed={pick(field)}
          aria-label={fieldSpoken(label, field)}
          data-testid={`label-field-${field}`}
          onClick={() => props.onPick?.(field)}
        />
      ))}
    </div>
  );
}

export default DrugLabel;
