/**
 * The full-page board of the math practice pages (ScratchBoard.tsx): the frame and the corner caps around BoardLayers, with
 * the question box in the middle. The study pages use QuestionBoard.tsx, which loads the same layers after the page opens.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import '../styles/math-board.css';
import BoardLayers, { type BoardLayersProps, type SeedArt, type ShellApi } from './BoardLayers';
import { BoardStage } from './BoardFrame';
import { ZOOM_FLOOR } from '../lib/math-board/board';
import { keepFocusOnScreen } from './boardfocus';
import { blockEdgeSwipe } from './boardedge';

export type { SeedArt, ShellApi };

export interface BoardShellProps extends Pick<BoardLayersProps, 'seed' | 'questionKey' | 'top' | 'panels' | 'onFocusChange'> {
  /** The math activity (sets the box width in CSS). */
  activity?: string;
  /** The question box's content (the card). */
  children: ReactNode;
}

export default function BoardShell({ activity, seed, questionKey, top, panels, onFocusChange, children }: BoardShellProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const marksRef = useRef<HTMLDivElement>(null);
  useEffect(() => (rootRef.current ? keepFocusOnScreen(rootRef.current) : undefined), []);
  useEffect(() => (rootRef.current ? blockEdgeSwipe(rootRef.current) : undefined), []);
  return (
    <div className="mb-root" ref={rootRef} data-shell="math" data-activity={activity} data-focus="false" data-testid="board-root" data-practice-page={activity} data-zoom="1" data-floor={ZOOM_FLOOR}>
      <div className="mb-surface">
        <BoardLayers layout="math" seed={seed} questionKey={questionKey} top={top} panels={panels} onFocusChange={onFocusChange} rootRef={rootRef} boxRef={boxRef} marksRef={marksRef}
          stage={<BoardStage boxRef={boxRef} marksRef={marksRef}>{children}</BoardStage>} />
      </div>
      {(['tl', 'tr', 'bl', 'br'] as const).map((at) => (<span key={at} className="mb-cap" data-at={at} aria-hidden="true" />))}
    </div>
  );
}
