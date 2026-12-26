/**
 * Small shared pieces of the math question pages: icons, round buttons, the order card, feedback, the progress bar and
 * the art. Every colour and size comes from CSS classes (src/styles/math-board.css); nothing here sets a style.
 */
import type { ReactNode } from 'react';
import { richParts } from '../lib/math-board/rich';
import type { LabelCard, OrderRow, Progress } from '../lib/math-board/problems';

/** Icon paths (24 x 24, stroked), from the approved canvas. */
const PATHS = {
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  back: 'M15 5l-7 7 7 7', close: 'M6 6l12 12M18 6L6 18', arrow: 'M5 12h14M13 6l6 6-6 6', check: 'M5 12.5l4.5 4.5L19 7',
  methods: 'M4 5h4v14H4zM10 5h4v14h-4zM16 5h4v14h-4z',
  cue: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0 0 12 3z',
  play: 'M8 5l11 7-11 7z', pause: 'M8 5v14M16 5v14',
  calc: 'M6 3h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM8 6h8v4H8zM8.5 13.5h.01M12 13.5h.01M15.5 13.5h.01M8.5 17h.01M12 17h.01M15.5 17h.01',
  speaker: 'M4 9v6h4l5 4V5L8 9zM16 9c1.5 1.5 1.5 4.5 0 6M18.5 6.5c3 3 3 8 0 11',
  flag: 'M6 21V4h10l-2 4 2 4H6', notes: 'M5 4h10l4 4v12H5zM15 4v4h4M8 12h8M8 16h6',
  pen: 'M17 3l4 4L9.5 18.5 4 20l1.5-5.5zM14.5 5.5l4 4M13 21h8',
  pencil: 'M17 3l4 4L9.5 18.5 4 20l1.5-5.5zM14.5 5.5l4 4M5.5 14.5l4 4',
  hi: 'M15 3l6 6-9 9H7l-2-2v-4zM9.5 8.5l6 6M4 21h8',
  eraser: 'M15.5 4.5l5 5L11 19H6.5l-3-3zM9 11l5 5M12 20h9',
  text: 'M4 7V5h11v2M9.5 5v14M7.5 19h4M15.5 12.5V11h6v1.5M18.5 11v8M17.3 19h2.4',
  hand: 'M6 3l12 9-5.5 1.2L10 19z',
  undo: 'M8 5L3 10l5 5M3 10h11a5.5 5.5 0 0 1 0 11h-3', redo: 'M16 5l5 5-5 5M21 10H10a5.5 5.5 0 0 0 0 11h3',
  wipe: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
  plain: 'M5 4h14v16H5z', rule: 'M5 4h14v16H5zM8 9h8M8 12.5h8M8 16h8', grid: 'M5 4h14v16H5zM5 9.3h14M5 14.7h14M9.7 4v16M14.3 4v16',
  dot: 'M5 4h14v16H5zM9 9h.01M12 9h.01M15 9h.01M9 12.5h.01M12 12.5h.01M15 12.5h.01M9 16h.01M12 16h.01M15 16h.01',
  info: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 11v6M12 7.5h.01', minus: 'M5 12h14', plus: 'M12 5v14M5 12h14',
  alert: 'M12 3l10 18H2zM12 10v5M12 18h.01',
  eye: 'M2 12c2.5-5 6-7.5 10-7.5s7.5 2.5 10 7.5c-2.5 5-6 7.5-10 7.5S4.5 17 2 12zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z',
  sliders: 'M5 4v4M5 14v6M12 4v10M12 20v0M19 4v2M19 12v8M3 10.5h4M10 16.5h4M17 8.5h4',
  zoomout: 'M10 4a6 6 0 1 0 0 12a6 6 0 1 0 0-12zM14.5 14.5L20 20M7.5 10h5',
  zoomin: 'M10 4a6 6 0 1 0 0 12a6 6 0 1 0 0-12zM14.5 14.5L20 20M7.5 10h5M10 7.5v5',
  strike: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM5.6 5.6l12.8 12.8',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 7v5l3 2', bksp: 'M9 5h11v14H9l-6-7zM13 10l4 4M17 10l-4 4',
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20, sw = 1.8 }: { name: IconName; size?: number; sw?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}

type Variant = 'ghost' | 'bare' | 'solid' | 'tach';
interface BtnProps {
  icon?: IconName;
  label: string;
  variant?: Variant;
  isize?: number;
  pressed?: boolean;
  onClick?: () => void;
  href?: string;
  /** Opens the page's shared flag dialog (the footer's FlagMount) instead of navigating. */
  flagOpener?: boolean;
  children?: ReactNode;
  playing?: boolean;
  disabled?: boolean;
  hidePhone?: boolean;
  phoneOnly?: boolean;
  testId?: string;
}

/** A round icon button (44 px, 52 px for the main action). With `href` it is a link that looks the same. */
export function IconButton({ icon, label, variant = 'ghost', isize = 20, pressed, onClick, href, flagOpener, children, playing, disabled, hidePhone, phoneOnly, testId }: BtnProps) {
  const body = children ?? (icon ? <Icon name={icon} size={isize} /> : null);
  const common = { 'aria-label': label, title: label, className: 'mb-btn', 'data-v': variant, 'data-playing': playing ? 'true' : undefined, 'data-hide-phone': hidePhone ? 'true' : undefined, 'data-phone-only': phoneOnly ? 'true' : undefined, 'data-testid': testId };
  if (flagOpener) return <button type="button" {...common} data-game-flag="">{body}</button>;
  if (href) return <a {...common} href={href}>{body}</a>;
  return (
    <button type="button" {...common} aria-pressed={pressed} onClick={onClick} disabled={disabled}>
      {body}
    </button>
  );
}

/** The cueory tachyyy tile: the brand artwork, one file per palette (public/brand/games). */
export function TachyyyTile() {
  return (
    <span className="mb-tachimg logo" aria-hidden="true">
      <img className="logo-day" src="/brand/games/tachyyy-light.svg" alt="" width={100} height={100} loading="lazy" decoding="async" draggable={false} />
      <img className="logo-evening" src="/brand/games/tachyyy-dark.svg" alt="" width={100} height={100} loading="lazy" decoding="async" draggable={false} />
    </span>
  );
}

export function Lab({ children, tone }: { children: ReactNode; tone?: 'accent' | 'ink' }) {
  return <span className="mb-lab" data-t={tone}>{children}</span>;
}

export function Keycap({ n }: { n: number | string }) {
  return <span className="mb-keycap" aria-hidden="true">{n}</span>;
}

export function Chip({ children, tone, icon }: { children: ReactNode; tone?: 'bad' | 'good'; icon?: IconName }) {
  return <span className="mb-chip" data-t={tone}>{icon ? <Icon name={icon} size={14} sw={2.2} /> : null}{children}</span>;
}

/** Text from the samples with <strong> segments, rendered as elements (never as HTML). */
export function Rich({ text }: { text: string }) {
  return <>{richParts(text).map((p, i) => (p.strong ? <strong key={i}>{p.text}</strong> : <span key={i}>{p.text}</span>))}</>;
}

/** The feedback line. Right and wrong each carry an icon and words, never colour alone. */
export function Feedback({ tone, children, testId }: { tone: 'good' | 'bad' | 'info'; children: ReactNode; testId?: string }) {
  const icon: IconName = tone === 'good' ? 'check' : tone === 'bad' ? 'close' : 'info';
  return (
    <output className="mb-fb" data-t={tone} data-testid={testId}>
      <Icon name={icon} size={20} sw={2.2} />
      <span>{children}</span>
    </output>
  );
}

export function OrderCard({ rows, side }: { rows: OrderRow[]; side?: ReactNode }) {
  return (
    <div className="mb-order">
      <dl className="mb-order-rows">
        {rows.map((r) => (
          <div className="mb-order-row" key={r.k} data-b={r.bold ? 'true' : undefined}>
            <dt>{r.k}</dt>
            <dd>{r.v}</dd>
          </div>
        ))}
      </dl>
      {side ? <div className="mb-order-side">{side}</div> : null}
    </div>
  );
}

export function LabelBox({ label, wide }: { label: LabelCard; wide?: boolean }) {
  return (
    <div className="mb-label" data-w={wide ? 'wide' : undefined}>
      <span className="mb-label-tag">{label.tag}</span>
      <span className="mb-label-name">{label.name}</span>
      {label.sub ? <span className="mb-label-sub">{label.sub}</span> : null}
      {label.strength ? <span className="mb-label-strength">{label.strength}</span> : null}
      {label.note ? <span className="mb-label-note">{label.note}</span> : null}
    </div>
  );
}

const ART = {
  bottle: { src: '/images/servier/math-objects/sma-syrup-bottle.png', w: 348, h: 848, alt: 'Amber medicine bottle' },
  vial: { src: '/images/servier/math-objects/sma-vial.png', w: 198, h: 395, alt: 'Injection vial' },
  ivbag: { src: '/images/servier/math-objects/sma-iv-bag.png', w: 418, h: 540, alt: 'IV bag on a pole with a drip chamber' },
  tablet: { src: '/images/servier/math-objects/sma-tablet.png', w: 343, h: 305, alt: 'Round tablet' },
} as const;
export type ArtName = keyof typeof ART;

/** Servier Medical Art object picture (credited only on the credits page). `h` is the shown height in CSS pixels. */
export function Art({ name, h }: { name: ArtName; h: 52 | 64 | 88 | 108 | 150 }) {
  const a = ART[name];
  return <img className="mb-art" data-h={h} src={a.src} alt={a.alt} width={Math.round((a.w * h) / a.h)} height={h} loading="lazy" decoding="async" draggable={false} />;
}

/** Progress segments: done in copper, the current one dark, the rest pale. */
export function ProgressBar({ p }: { p: Progress }) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    <span className="mb-prog" role="img" aria-label={`${p.word} ${p.n} of ${p.total}`}>
      <Lab>{p.word}</Lab>
      <span className="mb-segs" aria-hidden="true">
        {Array.from({ length: p.total }, (_, i) => (
          <span key={i} className="mb-seg" data-s={i < p.n - 1 ? 'done' : i === p.n - 1 ? 'cur' : undefined} />
        ))}
      </span>
      <span className="mb-count" aria-hidden="true">{pad(p.n)} / {pad(p.total)}</span>
    </span>
  );
}
