import type { ReactNode } from 'react';
import { Icon } from './icons';

export interface BackAction { label: string; href?: string; onClick?: () => void }

/** The top bar every fill-in screen shares: back, where you are, the emblem in the middle, then this screen's buttons. */
export function TopBar({ back, crumb, right }: { back: BackAction; crumb: string; right: ReactNode }) {
  return (
    <header className="fi-bar" data-study-bar>
      {back.href ? (
        <a className="fi-icon-button" href={back.href} aria-label={back.label}><Icon name="left" /></a>
      ) : (
        <button type="button" className="fi-icon-button" aria-label={back.label} onClick={back.onClick}><Icon name="left" /></button>
      )}
      <nav aria-label="Breadcrumb" className="fi-crumbs">
        <span className="fi-crumbs-all">My sets</span>
        <span aria-hidden="true" className="fi-crumbs-all">/</span>
        <span className="fi-crumb-now" aria-current="page">{crumb}</span>
      </nav>
      <Logo />
      <span className="fi-spacer" />
      {right}
    </header>
  );
}

/**
 * The cueory emblem at the top middle: the same brand v1.0 artwork files and the same .logo classes as the notebook's top bar
 * (global.css shows the Espresso file by day and the Ivory file in the evening). Never retyped or restyled.
 */
function Logo() {
  const widths = [96, 192, 384];
  const set = (mode: 'light' | 'dark') => widths.map((w) => `/brand/v1/emblem-${mode}-${w}.png ${w}w`).join(', ');
  return (
    <a className="fi-logo" href="/" aria-label="cueory home" data-variant="emblem">
      <span className="logo">
        {(['light', 'dark'] as const).map((mode) => (
          <img
            key={mode}
            className={mode === 'light' ? 'logo-day' : 'logo-evening'}
            src={`/brand/v1/emblem-${mode}-${widths[1]}.png`}
            srcSet={set(mode)}
            sizes="2.25rem"
            width={384}
            height={428}
            alt=""
            aria-hidden="true"
            loading="eager"
            data-image-priority="header"
            decoding="async"
            draggable={false}
          />
        ))}
      </span>
    </a>
  );
}
