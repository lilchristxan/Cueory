import { useEffect, useRef, type ReactNode } from 'react';
import { Logo } from '../../flashcards/Logo';
import { Icon } from '../../practicequiz/icons';
import { MODES, type ModeId, type View } from '../plan';

export interface ScreenProps<M extends ModeId> {
  view: Extract<View, { mode: M }>;
  phone: boolean;
  onExit: () => void;
}

interface Props {
  view: View;
  phone: boolean;
  onExit: () => void;
  /** The page scrolls, as on a lesson's own page, instead of the area under the bar. */
  flow?: boolean;
  /** The screen has its own first heading and moves focus to it. */
  ownHeading?: boolean;
  children: ReactNode;
}

/** The top bar around a borrowed study screen: back to the builder, the set and the tool, the emblem. */
export function Frame({ view, phone, onExit, flow, ownHeading, children }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const label = MODES.find((mode) => mode.id === view.mode)!.label;
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="pq-app sa-view" data-phone={phone ? '' : undefined} data-flow={flow ? '' : undefined} data-testid={`study-as-${view.mode}`}>
      <header className="pq-bar" data-study-bar>
        <button type="button" className="pq-icon-button" aria-label="Back to editing" onClick={onExit}><Icon name="left" /></button>
        {phone ? null : (
          <nav aria-label="Breadcrumb" className="pq-crumbs">
            <span className="sa-crumb-set">{view.title}</span>
            <span aria-hidden="true">/</span>
            <span className="pq-crumb-now" aria-current="page">{label}</span>
          </nav>
        )}
        <span className="pq-spacer" />
        <Logo className="pq-logo" />
      </header>
      {ownHeading ? null : <h1 ref={heading} tabIndex={-1} className="sr-only">{view.title}: {label}</h1>}
      {children}
    </div>
  );
}
