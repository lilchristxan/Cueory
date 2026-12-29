import type { ReactNode } from 'react';
import type { CalcState } from '../../lib/math-board/calculator';
import type { Progress } from '../../lib/math-board/problems';

export type SurfaceId =
  | 'math-practice' | 'math-pretest' | 'math-case' | 'questions' | 'unit-pretest' | 'learn'
  | 'review' | 'fill-in' | 'cards' | 'organizer-sort' | 'quiz-taker' | 'fill-in-practice'
  | 'label-it' | 'pretest-lockdown' | 'adaptive';

export type Layout = 'full' | 'page';

export interface ShellFeatures {
  board: boolean;
  hideTools: boolean;
  calculator: false | { start?: CalcState };
  tachyyy: false | 'stopwatch' | { countdown: { guessing: boolean; onTimeUp(): void } };
  readAloud: boolean;
  bookmark: boolean;
  flag: 'form' | false;
  fullscreen: boolean;
  crossOut: boolean;
}

export interface ShellAction {
  label: string;
  onClick?: () => void;
  href?: string;
  disabled?: boolean;
}

export interface QuestionShellProps {
  layout: Layout;
  surface: SurfaceId;
  questionKey: string | number;
  item?: { setId?: string; itemId: string };
  features?: Partial<ShellFeatures>;
  header?: { kicker?: string; progress?: Progress; count?: string; sample?: boolean };
  speech?: string;
  actions: { primary?: ShellAction; secondary?: ShellAction[]; extra?: ReactNode };
  chrome?: { backHref: string; crumbs: string[]; closeHref: string; homeHref: string };
  children: ReactNode;
}
