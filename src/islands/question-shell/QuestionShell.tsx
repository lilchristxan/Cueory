/**
 * The scratch board around a question box on the ordinary study pages (practice, learn, quiz, test, review). Christian's
 * rule (28 Nov 2026): the background outside the box is a writable board, whiteboard in Light and chalkboard in Evening,
 * with the writing tools on the side and along the bottom; zooming out shrinks the box (down to 70%) to free board space.
 *
 * The page keeps its own header. A small cluster at the top right holds the hide-tools eye and the tachyyy stopwatch, and,
 * only where the page is math, the calculator (a prop, so no other page shows it).
 * The box's own bottom row (QuestionActions: read aloud, flag, check or next) stays inside the box, so a page has one
 * read-aloud and one flag.
 *
 * The question is drawn first, in its own place, and answers without the board. The board's code (paper, writing surface,
 * tools) is loaded after the page opens, so it never weighs on a study page's first load; if it cannot load, the question
 * still works. In the page, the question comes before the tools, so a keyboard reaches it first.
 */
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, type ComponentType, type ReactNode, type RefObject } from 'react';
import { BoardStage, setVars } from '../BoardFrame';
import { keepFocusOnScreen } from '../boardfocus';
import { blockEdgeSwipe } from '../boardedge';
import type { SurfaceId } from './types';
import type { QuestionBoardOptions } from './PageBoardLayers';

// If the board's code cannot be fetched (offline, a stale page), the question simply stays as it is.
const Layers = lazy(async (): Promise<{ default: ComponentType<LayerProps> }> => {
  try { return await import('./PageBoardLayers'); } catch { return { default: () => null }; }
});

type LayerProps = QuestionBoardOptions & { questionKey?: string | number; rootRef: RefObject<HTMLDivElement | null>; boxRef: RefObject<HTMLDivElement | null>; marksRef: RefObject<HTMLDivElement | null> };

export type QuestionBoardProps = QuestionBoardOptions & { children: ReactNode; layout?: 'page'; surface?: SurfaceId; questionKey?: string | number };

/** The look of a question box on the board: the same plain card the study pages already use (Linen in Light, the dark surface in Evening). */
export const boardCard = 'rounded-xl border border-line bg-surface px-5 py-6 shadow-card sm:px-8';

export default function QuestionShell({ children, surface, questionKey, ...options }: QuestionBoardProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const marksRef = useRef<HTMLDivElement>(null);
  useEffect(() => (rootRef.current ? keepFocusOnScreen(rootRef.current) : undefined), []);
  useEffect(() => (rootRef.current ? blockEdgeSwipe(rootRef.current) : undefined), []);
  // On a study page the board runs edge to edge: it grows out of the page's text column to the full width of the window
  // (clientWidth leaves out the scrollbar, so the page never scrolls sideways).
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const fit = () => {
      const view = document.documentElement.clientWidth;
      // The board's CSS puts it edge to edge for a centered column, whatever the root font size: it only needs the scrollbar's width.
      for (const name of ['--mb-bleed-left', '--mb-bleed-w']) root.style.removeProperty(name);
      setVars(root, { '--mb-sb': `${Math.max(0, window.innerWidth - view)}px` });
      const box = root.getBoundingClientRect();
      if (Math.abs(box.left) <= 1 && Math.abs(box.width - view) <= 1) return;
      // A column that is not centered: measure where the board naturally sits and pull it out to the window's edge.
      const natural = box.left - (Number.parseFloat(getComputedStyle(root).marginLeft) || 0);
      setVars(root, { '--mb-bleed-left': `${-Math.round(natural)}px`, '--mb-bleed-w': `${view}px` });
    };
    fit();
    // The resize event as well as the observer: WebKit can report a window resize to the observer a frame or more late.
    window.addEventListener('resize', fit);
    if (typeof ResizeObserver === 'undefined') return () => window.removeEventListener('resize', fit);
    const ro = new ResizeObserver(fit);
    ro.observe(document.documentElement);
    return () => { window.removeEventListener('resize', fit); ro.disconnect(); };
  }, []);

  return (
    <div className="mb-root" ref={rootRef} data-shell="page" data-surface={surface} data-focus="false" data-testid="board-root" data-zoom="1">
      <div className="mb-surface">
        <BoardStage boxRef={boxRef} marksRef={marksRef}><div className="qb-content" data-question-scope>{children}</div></BoardStage>
        {typeof window === 'undefined' ? null : (
          <Suspense fallback={null}>
            <Layers {...options} questionKey={questionKey} rootRef={rootRef} boxRef={boxRef} marksRef={marksRef} />
          </Suspense>
        )}
      </div>
    </div>
  );
}
