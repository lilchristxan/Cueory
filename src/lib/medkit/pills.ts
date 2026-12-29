/** Tablet arithmetic and the pill tray's state, kept free of React so it can be tested. */

const EPS = 1e-6;

/** Whole numbers of half tablets in words: 3 becomes "1½ tablets". */
export function halvesText(halves: number): string {
  const h = Math.max(0, Math.round(halves));
  const whole = Math.floor(h / 2);
  const half = h % 2 === 1;
  if (h === 0) return '0 tablets';
  if (whole === 0) return '½ tablet';
  if (!half) return `${whole} ${whole === 1 ? 'tablet' : 'tablets'}`;
  return `${whole}½ tablets`;
}

/** How many tablets give the dose, as a plain number (1.5 for one and a half). */
export function tabletsFor(dose: number, strengthPerTablet: number): number {
  return dose / strengthPerTablet;
}

/** The dose in half tablets, or null when the dose is not a whole number of halves. */
export function halvesFor(dose: number, strengthPerTablet: number): number | null {
  if (!Number.isFinite(dose) || !Number.isFinite(strengthPerTablet) || strengthPerTablet <= 0 || dose < 0) return null;
  const h = (dose / strengthPerTablet) * 2;
  const r = Math.round(h);
  return Math.abs(h - r) <= EPS * Math.max(1, Math.abs(h)) ? r : null;
}

export type CupItem = 'whole' | 'half';

export interface TrayState {
  /** What is in the cup, in the order it was added, so the last one can be taken out. */
  cup: CupItem[];
  /** Cut halves waiting on the splitter. */
  spare: number;
}

export type TrayAction = { type: 'addWhole' } | { type: 'split' } | { type: 'addHalf' } | { type: 'removeLast' } | { type: 'clear' };

export interface TrayResult {
  state: TrayState;
  /** True when a split was asked for on a tablet that must not be split. */
  refused: boolean;
}

/** The cup holds at most this many whole tablets' worth. */
export const CUP_CAP_TABLETS = 6;
/** Cut halves waiting on the splitter never exceed this. */
export const SPARE_CAP = 4;

export const EMPTY_TRAY: TrayState = { cup: [], spare: 0 };

export function cupHalves(state: TrayState): number {
  return state.cup.reduce((n, item) => n + (item === 'whole' ? 2 : 1), 0);
}

/** A tray holding this many half tablets (the wholes first, then a half if odd). */
export function trayFromHalves(halves: number): TrayState {
  const h = Math.max(0, Math.min(CUP_CAP_TABLETS * 2, Math.round(halves)));
  const cup: CupItem[] = Array.from({ length: Math.floor(h / 2) }, () => 'whole');
  if (h % 2 === 1) cup.push('half');
  return { cup, spare: 0 };
}

export function trayReduce(state: TrayState, action: TrayAction, splittable: boolean): TrayResult {
  const same = { state, refused: false };
  const full = CUP_CAP_TABLETS * 2;
  switch (action.type) {
    case 'addWhole':
      return cupHalves(state) + 2 > full ? same : { state: { ...state, cup: [...state.cup, 'whole'] }, refused: false };
    case 'split':
      if (!splittable) return { state, refused: true };
      return state.spare + 2 > SPARE_CAP ? same : { state: { ...state, spare: state.spare + 2 }, refused: false };
    case 'addHalf':
      if (state.spare < 1 || cupHalves(state) + 1 > full) return same;
      return { state: { cup: [...state.cup, 'half'], spare: state.spare - 1 }, refused: false };
    case 'removeLast':
      return state.cup.length === 0 ? same : { state: { ...state, cup: state.cup.slice(0, -1) }, refused: false };
    case 'clear':
      return state.cup.length === 0 && state.spare === 0 ? same : { state: EMPTY_TRAY, refused: false };
  }
}
