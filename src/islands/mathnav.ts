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
  /**
   * Set only by the pre-test (src/islands/MathPretest.tsx). `record` takes each marked answer instead of saving it as
   * practice; `bar` adds the "Question 3 of 12" line and the skip button to the board.
   */
  record?: (activity: string, item: string, correct: boolean, options?: number) => void;
  pretest?: PretestBar;
}

export interface PretestBar {
  /** For example "Question 3 of 12". */
  count: string;
  onSkip: () => void;
  /** False on a board that already has its own "Don't know?" button. */
  showSkip: boolean;
  /** Move focus to the count line when it first shows (every question after the first), so a screen reader hears the new question number. */
  focus: boolean;
}

export interface ActivityProps<P extends Problem> {
  problem: P;
  nav: ActivityNav;
  /** Opens in the state the approved rendering shows (answered, with the calculator out): `?worked=1`. */
  worked: boolean;
  /** A desktop-size window (the board has room for the calculator beside the question). */
  wide: boolean;
}
