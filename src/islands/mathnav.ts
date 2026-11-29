import type { Problem } from '../lib/math-board/problems';

/** Where a question page's links go and what it is called, worked out by the page at build time. */
export interface ActivityNav {
  /** The practice module's slug (for example oral-meds), so answers are saved against the right lesson. */
  module: string;
  crumbs: string[];
  backHref: string;
  closeHref: string;
  homeHref: string;
  flagHref: string;
}

export interface ActivityProps<P extends Problem> {
  problem: P;
  nav: ActivityNav;
  /** Opens in the state the approved rendering shows (answered, with the calculator out): `?worked=1`. */
  worked: boolean;
  /** A desktop-size window (the board has room for the calculator beside the question). */
  wide: boolean;
}
