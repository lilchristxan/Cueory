/**
 * Icons for the study modes' controls (Christian, 2026-11-29: icons instead of text where the meaning is clear). Every
 * button that uses one keeps its old words as its accessible name (aria-label), so a screen reader hears no change.
 * Sizes and the round button shapes are tokens or Tailwind steps, never raw values.
 */
const base = {
  'aria-hidden': true,
  viewBox: '0 0 24 24',
  className: 'size-5 shrink-0',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

export const CheckMark = () => <svg {...base} strokeWidth={2.2}><path d="M20 6 9 17l-5-5" /></svg>;
/** The same tick, drawing itself once (study-motion.css). */
export const DrawnCheck = ({ className = 'size-5' }: { className?: string }) => <svg {...base} className={`study-check shrink-0 ${className}`} strokeWidth={2.2}><path d="M20 6 9 17l-5-5" pathLength={1} /></svg>;
export const NextArrow = () => <svg {...base}><path d="M9 6l6 6-6 6" /></svg>;
export const ResetArrow = () => <svg {...base}><path d="M4 12a8 8 0 0 1 13.7-5.6L20 9M20 4v5h-5M20 12a8 8 0 0 1-13.7 5.6L4 15M4 20v-5h5" /></svg>;
export const HintBulb = () => <svg {...base}><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z" /></svg>;
export const EyeOpen = () => <svg {...base}><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>;
export const EyeShut = () => <svg {...base}><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.5 6.6A17 17 0 0 0 2 12s3.6 7 10 7a10 10 0 0 0 4-.8M9.9 9.9a3 3 0 0 0 4.2 4.2" /></svg>;
export const KeyboardIcon = () => <svg {...base}><rect x="2.5" y="6" width="19" height="12" rx="2" /><path d="M6.5 10h.01M10 10h.01M14 10h.01M17.5 10h.01M7.5 14h9" /></svg>;
export const ListIcon = () => <svg {...base}><path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" /></svg>;
export const CrossMark = () => <svg {...base} strokeWidth={2.2}><path d="M6 6l12 12M18 6 6 18" /></svg>;
/** Almost: a wave, neither a tick nor a cross. */
export const AlmostMark = () => <svg {...base} strokeWidth={2.2}><path d="M4 9c2.7-3 5.3 3 8 0s5.3 3 8 0M4 15c2.7-3 5.3 3 8 0s5.3 3 8 0" /></svg>;

/** The round buttons: 48 px (one step above the 44 px tap minimum). */
export const roundPrimary = 'press inline-flex size-12 shrink-0 items-center justify-center rounded-pill bg-button text-on-button hover:bg-button-hover disabled:opacity-50';
export const roundPlain = 'press inline-flex size-12 shrink-0 items-center justify-center rounded-pill border border-control text-ink disabled:opacity-50';
