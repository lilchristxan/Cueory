/**
 * The part of the board that holds the question box: the box stage and the slot where the marks that go over the box are
 * drawn. It is small on purpose: on the study pages it is all that loads with the page, and the board's layers
 * (BoardLayers.tsx) arrive after it. The styles (src/styles/math-board.css) are imported by the page, so they are there from the start and the box never jumps.
 */
import type { ReactNode, RefObject } from 'react';

/** Sets CSS custom properties through the CSSOM (allowed by the page's CSP, unlike a style attribute). */
export const setVars = (el: Element | null, vars: Record<string, string | number>) => {
  if (!(el instanceof HTMLElement) && !(el instanceof SVGElement)) return;
  for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, String(v));
};

export function BoardStage({ boxRef, marksRef, children }: { boxRef: RefObject<HTMLDivElement | null>; marksRef: RefObject<HTMLDivElement | null>; children: ReactNode }) {
  return (
    <div className="mb-stage">
      <div className="mb-box" ref={boxRef} data-testid="question-box">
        {children}
        <div className="mb-marks-slot" ref={marksRef} />
      </div>
    </div>
  );
}
