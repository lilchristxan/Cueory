/**
 * The cueory logo at the top middle: the same brand v1.0 emblem files and the same .logo classes as the Notebook and
 * Wordmark.astro (global.css shows the Espresso file by day and the Ivory file in the evening). Never retyped or restyled.
 */
export function Logo({ className = 'fc-logo' }: { className?: string }) {
  const widths = [96, 192, 384];
  const set = (mode: 'light' | 'dark') => widths.map((w) => `/brand/v1/emblem-${mode}-${w}.png ${w}w`).join(', ');
  return (
    <a className={className} href="/" aria-label="cueory home" data-variant="emblem">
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
