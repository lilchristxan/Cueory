import { useId } from 'react';
import type { ReactElement } from 'react';
import type { PatientBand } from '../../lib/medkit/types';
import { barcodeBars, barcodeWidth } from '../../lib/medkit/time';

type Size = 'sm' | 'md';

interface Layout {
  w: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  holes: number[];
  holeY: number;
  snapX: number;
  panelX: number;
  panelW: number;
  twoLines: boolean;
  nameY: number;
  nameFont: number;
  dobY: number;
  dobFont: number;
  mrnY: number;
  mrnFont: number;
  barX: number;
  barY: number;
  barW: number;
  barH: number;
  alertFont: number;
}

const LAYOUT: Record<Size, Layout> = {
  md: {
    w: 360, left: 8, right: 352, top: 14, bottom: 112, holes: [24, 38, 52], holeY: 63, snapX: 334, panelX: 72, panelW: 248, twoLines: false,
    nameY: 50, nameFont: 25, dobY: 76, dobFont: 19, mrnY: 98, mrnFont: 14, barX: 196, barY: 84, barW: 124, barH: 20, alertFont: 19,
  },
  sm: {
    w: 240, left: 6, right: 234, top: 10, bottom: 138, holes: [18, 28], holeY: 74, snapX: 220, panelX: 38, panelW: 172, twoLines: true,
    nameY: 42, nameFont: 23, dobY: 96, dobFont: 19, mrnY: 118, mrnFont: 12.5, barX: 140, barY: 106, barW: 70, barH: 18, alertFont: 15,
  },
};

const CHAR = 0.61;
const fit = (text: string, base: number, avail: number): number => Math.min(base, Math.floor((avail / (text.length * CHAR)) * 10) / 10);

function splitName(name: string): [string, string] {
  const i = name.indexOf(', ');
  return i > 0 ? [name.slice(0, i + 2), name.slice(i + 2)] : [name, ''];
}

function Bars({ mrn, x, y, w, h }: { mrn: string; x: number; y: number; w: number; h: number }): ReactElement {
  const bars = barcodeBars(mrn);
  const total = barcodeWidth(bars);
  const k = w / total;
  return (
    <g className="mk-band-bars">
      {bars.map((b, i) => (
        <rect key={i} x={Math.round((x + b.x * k) * 100) / 100} y={y} width={Math.round(b.w * k * 100) / 100} height={h} />
      ))}
    </g>
  );
}

export function Wristband({ patient, size = 'md', testId }: { patient: PatientBand; size?: Size; testId?: string }): ReactElement {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const L = LAYOUT[size];
  const g = (n: string): string => `${uid}-${n}`;
  const hasAllergy = patient.allergies.length > 0;
  const stripH = L.bottom - L.top;
  const alertTop = L.bottom + 8;
  const alertH = size === 'sm' ? 54 : 38;
  const H = (hasAllergy ? alertTop + alertH : L.bottom) + 14;
  const bow = size === 'sm' ? 6 : 9;
  const strap = `M ${L.left} ${L.top + 8} Q ${L.w / 2} ${L.top - bow} ${L.right} ${L.top + 8} L ${L.right} ${L.bottom - 6} Q ${L.w / 2} ${L.bottom + bow - 2} ${L.left} ${L.bottom - 6} Z`;
  const alertPath = `M ${L.left} ${alertTop + 4} Q ${L.w / 2} ${alertTop - 3} ${L.right} ${alertTop + 4} L ${L.right} ${alertTop + alertH - 3} Q ${L.w / 2} ${alertTop + alertH + 4} ${L.left} ${alertTop + alertH - 3} Z`;
  const textW = L.panelW;
  const [n1, n2] = splitName(patient.name);
  const nameFont = L.twoLines ? Math.min(fit(n1, L.nameFont, textW), n2 ? fit(n2, L.nameFont, textW) : L.nameFont) : fit(patient.name, L.nameFont, textW);
  const dobText = `DOB ${patient.dob}`;
  const mrnText = `MRN ${patient.mrn}`;
  const dobFont = fit(dobText, L.dobFont, L.twoLines ? textW : L.barX + L.barW - L.panelX);
  const allergyList = patient.allergies.join(', ');
  const alertFull = `ALLERGY ${allergyList}`;
  const alertFont = L.twoLines ? Math.min(L.alertFont, fit(allergyList, 18, L.snapX - L.panelX - 4)) : fit(alertFull, L.alertFont, L.snapX - L.panelX + 24);
  const label = `Identification band: ${patient.name}, date of birth ${patient.dob}, MRN ${patient.mrn}${hasAllergy ? `. Allergy: ${allergyList}` : ''}`;
  return (
    <span className="mk-band" data-size={size} role="img" aria-label={label} data-testid={testId}>
      <svg className="mk-band-svg" viewBox={`0 0 ${L.w} ${H}`} focusable="false" aria-hidden="true">
        <defs>
          <linearGradient id={g('s')} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="mk-band-sa" />
            <stop offset="0.55" className="mk-band-sb" />
            <stop offset="1" className="mk-band-sc" />
          </linearGradient>
          <linearGradient id={g('r')} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="mk-band-ra" />
            <stop offset="1" className="mk-band-rb" />
          </linearGradient>
          <linearGradient id={g('sheen')} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" className="mk-band-sheen-0" />
            <stop offset="0.3" className="mk-band-sheen-1" />
            <stop offset="0.5" className="mk-band-sheen-0" />
            <stop offset="1" className="mk-band-sheen-0" />
          </linearGradient>
          <radialGradient id={g('snap')} cx="0.35" cy="0.3" r="0.8">
            <stop offset="0" className="mk-band-snap-a" />
            <stop offset="1" className="mk-band-snap-b" />
          </radialGradient>
          <filter id={g('blur')} x="-10%" y="-30%" width="120%" height="170%">
            <feGaussianBlur stdDeviation="4" />
          </filter>
          <clipPath id={g('clip')}>
            <path d={strap} />
          </clipPath>
        </defs>
        <path className="mk-band-shadow" d={strap} transform="translate(2 8)" filter={`url(#${g('blur')})`} />
        <path d={strap} fill={`url(#${g('s')})`} />
        <path className="mk-band-edge" d={strap} fill="none" strokeWidth="1.2" />
        <g clipPath={`url(#${g('clip')})`}>
          <rect x={L.left} y={L.top - 12} width={L.w} height={stripH + 24} fill={`url(#${g('sheen')})`} />
          <rect className="mk-band-panel" x={L.panelX - 8} y={L.top + 6} width={L.panelW + 16} height={stripH - 6} rx="5" />
        </g>
        {L.holes.map((x) => (
          <g key={x}>
            <circle className="mk-band-hole" cx={x} cy={L.holeY} r={size === 'sm' ? 3.4 : 4.4} />
            <circle className="mk-band-hole-hi" cx={x} cy={L.holeY} r={size === 'sm' ? 3.4 : 4.4} fill="none" />
          </g>
        ))}
        <circle className="mk-band-snap-ring" cx={L.snapX} cy={L.holeY} r={size === 'sm' ? 8 : 10} />
        <circle cx={L.snapX} cy={L.holeY} r={size === 'sm' ? 5.6 : 7} fill={`url(#${g('snap')})`} />
        {L.twoLines ? (
          <>
            <text className="mk-band-name" x={L.panelX} y={L.nameY} fontSize={nameFont}>
              {n1}
            </text>
            <text className="mk-band-name" x={L.panelX} y={L.nameY + nameFont + 2} fontSize={nameFont}>
              {n2}
            </text>
          </>
        ) : (
          <text className="mk-band-name" x={L.panelX} y={L.nameY} fontSize={nameFont}>
            {patient.name}
          </text>
        )}
        <line className="mk-band-rule" x1={L.panelX} y1={L.dobY - L.dobFont - 3} x2={L.panelX + L.panelW} y2={L.dobY - L.dobFont - 3} />
        <text className="mk-band-dob" x={L.panelX} y={L.dobY} fontSize={dobFont}>
          {dobText}
        </text>
        <text className="mk-band-mrn" x={L.panelX} y={L.mrnY} fontSize={L.mrnFont}>
          {mrnText}
        </text>
        <Bars mrn={patient.mrn} x={L.barX} y={L.barY} w={L.barW} h={L.barH} />
        {hasAllergy ? (
          <g>
            <path className="mk-band-shadow" d={alertPath} transform="translate(2 6)" filter={`url(#${g('blur')})`} />
            <path d={alertPath} fill={`url(#${g('r')})`} />
            <path className="mk-band-alert-edge" d={alertPath} fill="none" strokeWidth="1" />
            <circle className="mk-band-snap-ring" cx={L.snapX + 4} cy={alertTop + alertH / 2} r={size === 'sm' ? 6 : 7} />
            <circle cx={L.snapX + 4} cy={alertTop + alertH / 2} r={size === 'sm' ? 4 : 5} fill={`url(#${g('snap')})`} />
            {L.twoLines ? (
              <>
                <text className="mk-band-alert mk-band-alert-word" x={L.panelX - 22} y={alertTop + 20} fontSize={16}>
                  ALLERGY
                </text>
                <text className="mk-band-alert" x={L.panelX - 22} y={alertTop + 42} fontSize={alertFont}>
                  {allergyList}
                </text>
              </>
            ) : (
              <text className="mk-band-alert" x={L.panelX - 22} y={alertTop + alertH / 2 + alertFont * 0.36} fontSize={alertFont}>
                <tspan className="mk-band-alert-word">ALLERGY</tspan>
                <tspan> {allergyList}</tspan>
              </text>
            )}
          </g>
        ) : null}
      </svg>
    </span>
  );
}
