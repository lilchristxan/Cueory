import { useId } from 'react';
import type { ReactElement } from 'react';
import type { ClockData } from '../../lib/medkit/types';
import { digitalDigits, format12, hour12, hourAngle, isPm, minuteAngle, sevenSegments } from '../../lib/medkit/time';
import type { Segment } from '../../lib/medkit/time';

type Size = 'sm' | 'md' | 'lg';

interface FaceProps {
  time: ClockData;
  size: Size;
  uid: string;
}

const NAMES = { wall: 'Wall clock', watch: 'Wristwatch', digital: 'Digital clock' } as const;

function polar(r: number, deg: number, cx = 100, cy = 100): { x: number; y: number } {
  const a = (deg * Math.PI) / 180;
  return { x: cx + r * Math.sin(a), y: cy - r * Math.cos(a) };
}

const f1 = (n: number): string => (Math.round(n * 10) / 10).toString();

function Ticks({ cx, cy, r1, r2, rHour, sm }: { cx: number; cy: number; r1: number; r2: number; rHour: number; sm: boolean }): ReactElement {
  const out: ReactElement[] = [];
  for (let i = 0; i < 60; i += 1) {
    const hour = i % 5 === 0;
    if (sm && !hour) continue;
    const a = polar(hour ? rHour : r1, i * 6, cx, cy);
    const b = polar(r2, i * 6, cx, cy);
    out.push(<line key={i} className={hour ? 'mk-clock-tick-hour' : 'mk-clock-tick'} x1={f1(a.x)} y1={f1(a.y)} x2={f1(b.x)} y2={f1(b.y)} />);
  }
  return <g>{out}</g>;
}

function Numerals({ cx, cy, r, className, only, offset = 0 }: { cx: number; cy: number; r: number; className: string; only?: number[]; offset?: number }): ReactElement {
  const out: ReactElement[] = [];
  for (let n = 1; n <= 12; n += 1) {
    if (only && !only.includes(n)) continue;
    const p = polar(r, n * 30, cx, cy);
    out.push(
      <text key={n} className={className} x={f1(p.x)} y={f1(p.y)} textAnchor="middle" dominantBaseline="central">
        {n + offset}
      </text>,
    );
  }
  return <g>{out}</g>;
}

function AmPmWindow({ time, cx, y, w, h }: { time: ClockData; cx: number; y: number; w: number; h: number }): ReactElement {
  return (
    <g>
      <rect className="mk-clock-win" x={cx - w / 2} y={y} width={w} height={h} rx={h * 0.22} />
      <text className="mk-clock-win-text" x={cx} y={y + h / 2} textAnchor="middle" dominantBaseline="central" fontSize={h * 0.72}>
        {isPm(time) ? 'PM' : 'AM'}
      </text>
    </g>
  );
}

function WallFace({ time, size, uid }: FaceProps): ReactElement {
  const sm = size === 'sm';
  const ha = hourAngle(time);
  const ma = minuteAngle(time);
  const g = (n: string): string => `${uid}-${n}`;
  return (
    <svg className="mk-clock-svg" viewBox="0 0 200 200" focusable="false" aria-hidden="true">
      <defs>
        <linearGradient id={g('bz')} x1="0.15" y1="0" x2="0.85" y2="1">
          <stop offset="0" className="mk-clock-bz-a" />
          <stop offset="0.35" className="mk-clock-bz-b" />
          <stop offset="0.7" className="mk-clock-bz-c" />
          <stop offset="1" className="mk-clock-bz-d" />
        </linearGradient>
        <linearGradient id={g('rim')} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0" className="mk-clock-rim-a" />
          <stop offset="0.5" className="mk-clock-rim-b" />
          <stop offset="1" className="mk-clock-rim-c" />
        </linearGradient>
        <radialGradient id={g('dial')} cx="0.4" cy="0.35" r="0.8">
          <stop offset="0" className="mk-clock-dial-a" />
          <stop offset="1" className="mk-clock-dial-b" />
        </radialGradient>
        <radialGradient id={g('shade')} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0.9" className="mk-clock-shade-0" />
          <stop offset="1" className="mk-clock-shade-1" />
        </radialGradient>
        <radialGradient id={g('cap')} cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" className="mk-clock-cap-a" />
          <stop offset="1" className="mk-clock-cap-b" />
        </radialGradient>
        <linearGradient id={g('glare')} x1="0.2" y1="0" x2="0.6" y2="1">
          <stop offset="0" className="mk-clock-glare-a" />
          <stop offset="1" className="mk-clock-glare-b" />
        </linearGradient>
        <filter id={g('blur')} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="1.6" />
        </filter>
        <filter id={g('drop')} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="4" />
        </filter>
        <clipPath id={g('clip')}>
          <circle cx="100" cy="100" r="82" />
        </clipPath>
      </defs>
      <ellipse className="mk-clock-drop" cx="102" cy="106" rx="96" ry="94" filter={`url(#${g('drop')})`} />
      <circle cx="100" cy="100" r="97" fill={`url(#${g('bz')})`} />
      <circle cx="100" cy="100" r="96" fill="none" strokeWidth="1.6" stroke={`url(#${g('rim')})`} />
      <circle className="mk-clock-bz-line" cx="100" cy="100" r="88.5" fill="none" strokeWidth="1" />
      <circle cx="100" cy="100" r="84" fill={`url(#${g('bz')})`} transform="rotate(180 100 100)" />
      <circle cx="100" cy="100" r="82" fill={`url(#${g('dial')})`} />
      <circle cx="100" cy="100" r="82" fill={`url(#${g('shade')})`} />
      <g clipPath={`url(#${g('clip')})`}>
        <circle className="mk-clock-inner" cx="100" cy="100" r="85" fill="none" strokeWidth="6" filter={`url(#${g('blur')})`} />
      </g>
      <Ticks cx={100} cy={100} r1={74} r2={78.5} rHour={69} sm={sm} />
      <Numerals cx={100} cy={100} r={58} className={sm ? 'mk-clock-num mk-clock-num-sm' : 'mk-clock-num'} only={sm ? [3, 6, 9, 12] : undefined} />
      <AmPmWindow time={time} cx={100} y={sm ? 118 : 128} w={sm ? 40 : 34} h={sm ? 20 : 16} />
      <g transform="translate(2.5 4)" filter={`url(#${g('blur')})`} className="mk-clock-hand-shadow">
        <polygon points="95.5,100 98.7,50 101.3,50 104.5,100 102.2,112 97.8,112" transform={`rotate(${ha} 100 100)`} />
        <polygon points="96.6,100 99,22 101,22 103.4,100 101.6,116 98.4,116" transform={`rotate(${ma} 100 100)`} />
      </g>
      <polygon className="mk-clock-hand" points="95.5,100 98.7,50 101.3,50 104.5,100 102.2,112 97.8,112" transform={`rotate(${ha} 100 100)`} />
      <polygon className="mk-clock-hand" points="96.6,100 99,22 101,22 103.4,100 101.6,116 98.4,116" transform={`rotate(${ma} 100 100)`} />
      <line className="mk-clock-hand-hi" x1="100" y1="98" x2="100" y2="54" transform={`rotate(${ha} 100 100)`} />
      <line className="mk-clock-hand-hi" x1="100" y1="98" x2="100" y2="28" transform={`rotate(${ma} 100 100)`} />
      <g className="mk-clock-second">
        <line x1="100" y1="118" x2="100" y2="20" strokeWidth="1.4" />
        <circle cx="100" cy="34" r="2.6" />
      </g>
      <circle cx="100" cy="100" r="5.6" fill={`url(#${g('cap')})`} />
      <circle className="mk-clock-second-dot" cx="100" cy="100" r="2" />
      <path d="M 28 78 A 76 76 0 0 1 122 26 A 100 100 0 0 0 28 78 Z" fill={`url(#${g('glare')})`} />
      <ellipse className="mk-clock-spec" cx="146" cy="150" rx="26" ry="6" transform="rotate(-38 146 150)" />
    </svg>
  );
}

function WatchFace({ time, size, uid }: FaceProps): ReactElement {
  const sm = size === 'sm';
  const ha = hourAngle(time);
  const ma = minuteAngle(time);
  const g = (n: string): string => `${uid}-${n}`;
  const cx = 100;
  const cy = 150;
  const stitches: ReactElement[] = [];
  for (let i = 0; i < 9; i += 1) {
    stitches.push(<line key={`t${i}`} className="mk-clock-stitch" x1={77} y1={6 + i * 9.5} x2={77} y2={10.5 + i * 9.5} />);
    stitches.push(<line key={`u${i}`} className="mk-clock-stitch" x1={123} y1={6 + i * 9.5} x2={123} y2={10.5 + i * 9.5} />);
    stitches.push(<line key={`v${i}`} className="mk-clock-stitch" x1={77} y1={214 + i * 9.5} x2={77} y2={218.5 + i * 9.5} />);
    stitches.push(<line key={`w${i}`} className="mk-clock-stitch" x1={123} y1={214 + i * 9.5} x2={123} y2={218.5 + i * 9.5} />);
  }
  const holes: ReactElement[] = [];
  for (let i = 0; i < 5; i += 1) holes.push(<circle key={i} className="mk-clock-hole" cx="100" cy={236 + i * 11} r="2.3" />);
  return (
    <svg className="mk-clock-svg" viewBox="0 0 200 300" focusable="false" aria-hidden="true">
      <defs>
        <linearGradient id={g('strap')} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" className="mk-clock-strap-b" />
          <stop offset="0.5" className="mk-clock-strap-a" />
          <stop offset="1" className="mk-clock-strap-b" />
        </linearGradient>
        <linearGradient id={g('steel')} x1="0.1" y1="0" x2="0.9" y2="1">
          <stop offset="0" className="mk-clock-steel-a" />
          <stop offset="0.3" className="mk-clock-steel-b" />
          <stop offset="0.55" className="mk-clock-steel-d" />
          <stop offset="1" className="mk-clock-steel-c" />
        </linearGradient>
        <linearGradient id={g('steel2')} x1="0.9" y1="0" x2="0.1" y2="1">
          <stop offset="0" className="mk-clock-steel-c" />
          <stop offset="0.5" className="mk-clock-steel-d" />
          <stop offset="1" className="mk-clock-steel-b" />
        </linearGradient>
        <radialGradient id={g('dial')} cx="0.4" cy="0.35" r="0.85">
          <stop offset="0" className="mk-clock-field-a" />
          <stop offset="1" className="mk-clock-field-b" />
        </radialGradient>
        <linearGradient id={g('glare')} x1="0.2" y1="0" x2="0.6" y2="1">
          <stop offset="0" className="mk-clock-glare-a" />
          <stop offset="1" className="mk-clock-glare-b" />
        </linearGradient>
        <filter id={g('blur')} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="1.4" />
        </filter>
        <filter id={g('drop')} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="4" />
        </filter>
      </defs>
      <rect className="mk-clock-drop" x="62" y="6" width="80" height="290" rx="10" filter={`url(#${g('drop')})`} />
      <path d="M 62 0 L 138 0 L 134 104 L 66 104 Z" fill={`url(#${g('strap')})`} />
      <path d="M 66 196 L 134 196 L 138 300 L 62 300 Z" fill={`url(#${g('strap')})`} />
      <g>{stitches}</g>
      <g>{holes}</g>
      <rect className="mk-clock-keeper" x="62" y="266" width="76" height="9" rx="2" />
      <rect className="mk-clock-lug" x="56" y="88" width="14" height="32" rx="5" fill={`url(#${g('steel')})`} />
      <rect className="mk-clock-lug" x="130" y="88" width="14" height="32" rx="5" fill={`url(#${g('steel2')})`} />
      <rect className="mk-clock-lug" x="56" y="180" width="14" height="32" rx="5" fill={`url(#${g('steel')})`} />
      <rect className="mk-clock-lug" x="130" y="180" width="14" height="32" rx="5" fill={`url(#${g('steel2')})`} />
      <rect className="mk-clock-crown" x="164" y="138" width="14" height="24" rx="3.5" fill={`url(#${g('steel2')})`} />
      <g className="mk-clock-crown-ridges">
        <line x1="168" y1="141" x2="168" y2="159" />
        <line x1="172" y1="141" x2="172" y2="159" />
        <line x1="176" y1="141" x2="176" y2="159" />
      </g>
      <rect className="mk-clock-crown-neck" x="158" y="145" width="8" height="10" />
      <circle className="mk-clock-case-edge" cx={cx} cy={cy} r="69" fill={`url(#${g('steel')})`} />
      <circle cx={cx} cy={cy} r="62" fill={`url(#${g('steel2')})`} />
      <circle className="mk-clock-bz-line" cx={cx} cy={cy} r="59.5" fill="none" strokeWidth="1" />
      <circle cx={cx} cy={cy} r="57" fill={`url(#${g('dial')})`} />
      <Ticks cx={cx} cy={cy} r1={52.5} r2={55.5} rHour={50} sm={sm} />
      <Numerals cx={cx} cy={cy} r={sm ? 40 : 44} className={sm ? 'mk-clock-wnum mk-clock-wnum-sm' : 'mk-clock-wnum'} only={sm ? [3, 6, 9, 12] : undefined} />
      {sm ? null : <circle className="mk-clock-ring" cx={cx} cy={cy} r="34.5" fill="none" strokeWidth="0.6" />}
      {sm ? null : (
        <g>
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => {
            const p = polar(27.5, n * 30, cx, cy);
            return (
              <text key={n} className="mk-clock-wnum2" x={f1(p.x)} y={f1(p.y)} textAnchor="middle" dominantBaseline="central">
                {n === 12 ? 24 : n + 12}
              </text>
            );
          })}
        </g>
      )}
      <AmPmWindow time={time} cx={cx} y={sm ? cy + 11 : cy + 6} w={sm ? 28 : 17} h={sm ? 14 : 8.5} />
      <g transform="translate(1.8 3)" filter={`url(#${g('blur')})`} className="mk-clock-hand-shadow">
        <polygon points="96.5,150 100,115 103.5,150" transform={`rotate(${ha} 100 150)`} />
        <polygon points="97.2,150 100,96 102.8,150" transform={`rotate(${ma} 100 150)`} />
      </g>
      <polygon className="mk-clock-lume" points="95.4,150 100,117 104.6,150 100,156" transform={`rotate(${ha} 100 150)`} />
      <polygon className="mk-clock-lume" points="96.8,150 100,98 103.2,150 100,158" transform={`rotate(${ma} 100 150)`} />
      <circle className="mk-clock-lume-cap" cx={cx} cy={cy} r="3.6" />
      <path d="M 52 124 A 50 50 0 0 1 112 100 A 70 70 0 0 0 52 124 Z" fill={`url(#${g('glare')})`} />
      <circle className="mk-clock-glass-edge" cx={cx} cy={cy} r="57" fill="none" strokeWidth="1.2" />
    </svg>
  );
}

const SEG_W = 30;
const SEG_H = 64;
const SEG_T = 6.4;
const SEG_G = 1.1;

function segPoints(seg: Segment, x: number, y: number): string {
  const t = SEG_T;
  const g = SEG_G;
  const h = (cy: number): string =>
    [
      [x + g, cy],
      [x + g + t / 2, cy - t / 2],
      [x + SEG_W - g - t / 2, cy - t / 2],
      [x + SEG_W - g, cy],
      [x + SEG_W - g - t / 2, cy + t / 2],
      [x + g + t / 2, cy + t / 2],
    ]
      .map((p) => `${f1(p[0]!)},${f1(p[1]!)}`)
      .join(' ');
  const v = (cx: number, y0: number, y1: number): string =>
    [
      [cx, y0 + g],
      [cx + t / 2, y0 + g + t / 2],
      [cx + t / 2, y1 - g - t / 2],
      [cx, y1 - g],
      [cx - t / 2, y1 - g - t / 2],
      [cx - t / 2, y0 + g + t / 2],
    ]
      .map((p) => `${f1(p[0]!)},${f1(p[1]!)}`)
      .join(' ');
  const mid = y + SEG_H / 2;
  switch (seg) {
    case 'a':
      return h(y + t / 2);
    case 'g':
      return h(mid);
    case 'd':
      return h(y + SEG_H - t / 2);
    case 'f':
      return v(x + t / 2, y + t / 2, mid);
    case 'b':
      return v(x + SEG_W - t / 2, y + t / 2, mid);
    case 'e':
      return v(x + t / 2, mid, y + SEG_H - t / 2);
    default:
      return v(x + SEG_W - t / 2, mid, y + SEG_H - t / 2);
  }
}

const ALL: Segment[] = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

function Digit({ value, x, y }: { value: number | null; x: number; y: number }): ReactElement {
  const lit = value === null ? [] : sevenSegments(value);
  return (
    <g>
      {ALL.map((s) => (
        <polygon key={s} className={lit.includes(s) ? 'mk-clock-seg mk-clock-seg-on' : 'mk-clock-seg'} points={segPoints(s, x, y)} />
      ))}
    </g>
  );
}

function DigitalFace({ time, uid }: FaceProps): ReactElement {
  const d = digitalDigits(time);
  const pm = isPm(time);
  const g = (n: string): string => `${uid}-${n}`;
  const y = 36;
  return (
    <svg className="mk-clock-svg" viewBox="0 0 260 140" focusable="false" aria-hidden="true">
      <defs>
        <linearGradient id={g('case')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="mk-clock-case-b" />
          <stop offset="0.5" className="mk-clock-case-a" />
          <stop offset="1" className="mk-clock-case-c" />
        </linearGradient>
        <linearGradient id={g('lcd')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="mk-clock-lcd-a" />
          <stop offset="1" className="mk-clock-lcd-b" />
        </linearGradient>
        <linearGradient id={g('glare')} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0" className="mk-clock-glare-a" />
          <stop offset="1" className="mk-clock-glare-b" />
        </linearGradient>
        <filter id={g('glow')} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="2.2" />
        </filter>
        <filter id={g('drop')} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="4" />
        </filter>
      </defs>
      <rect className="mk-clock-drop" x="8" y="18" width="248" height="118" rx="18" filter={`url(#${g('drop')})`} />
      <rect x="4" y="6" width="252" height="122" rx="16" fill={`url(#${g('case')})`} />
      <rect className="mk-clock-rim-line" x="4.8" y="6.8" width="250.4" height="120.4" rx="15.4" fill="none" strokeWidth="1.2" />
      <rect className="mk-clock-lcd-frame" x="16" y="18" width="228" height="98" rx="8" />
      <rect x="19" y="21" width="222" height="92" rx="6" fill={`url(#${g('lcd')})`} />
      <g className="mk-clock-glow" filter={`url(#${g('glow')})`}>
        {d.map((v, i) => {
          const x = [30, 66, 120, 156][i]!;
          return v === null ? null : sevenSegments(v).map((s) => <polygon key={`${i}${s}`} className="mk-clock-seg-on" points={segPoints(s, x, y + 6)} />);
        })}
      </g>
      <Digit value={d[0]} x={30} y={y + 6} />
      <Digit value={d[1]} x={66} y={y + 6} />
      <Digit value={d[2]} x={120} y={y + 6} />
      <Digit value={d[3]} x={156} y={y + 6} />
      <g className="mk-clock-colon">
        <rect x="104.5" y={y + 22} width="6.4" height="6.4" rx="1" />
        <rect x="104.5" y={y + 42} width="6.4" height="6.4" rx="1" />
      </g>
      <text className={pm ? 'mk-clock-ind' : 'mk-clock-ind mk-clock-ind-on'} x="217" y={y + 24} textAnchor="middle" dominantBaseline="central">
        AM
      </text>
      <text className={pm ? 'mk-clock-ind mk-clock-ind-on' : 'mk-clock-ind'} x="217" y={y + 52} textAnchor="middle" dominantBaseline="central">
        PM
      </text>
      <rect x="19" y="21" width="222" height="92" rx="6" fill={`url(#${g('glare')})`} opacity="0.5" />
      <path d="M 19 21 L 140 21 L 96 113 L 19 113 Z" className="mk-clock-sheen" />
    </svg>
  );
}

export function Clock({ time, size = 'md', testId }: { time: ClockData; size?: Size; testId?: string }): ReactElement {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const label = `${NAMES[time.face]} showing ${format12(time)}`;
  const props: FaceProps = { time, size, uid };
  return (
    <span className="mk-clock" data-face={time.face} data-size={size} role="img" aria-label={label} data-testid={testId} data-hour12={hour12(time)}>
      {time.face === 'wall' ? <WallFace {...props} /> : time.face === 'watch' ? <WatchFace {...props} /> : <DigitalFace {...props} />}
    </span>
  );
}
