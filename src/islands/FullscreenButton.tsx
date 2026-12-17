import { useEffect, useState } from 'react';
import { fullscreenActive, fullscreenAvailable, fullscreenLabel, toggleFullscreen, watchFullscreen } from '../scripts/fullscreen';

/** The full-screen icon button for React study bars. The caller passes its bar's icon-button class. */
export default function FullscreenButton({ className, extra }: { className?: string; extra?: Record<string, string> }) {
  const [available, setAvailable] = useState(false);
  const [active, setActive] = useState(false);
  useEffect(() => {
    setAvailable(fullscreenAvailable());
    setActive(fullscreenActive());
    return watchFullscreen(setActive);
  }, []);
  if (!available) return null;
  return (
    <button type="button" className={className} aria-label={fullscreenLabel(active)} aria-pressed={active} data-testid="fullscreen-toggle" {...extra} onClick={() => { void toggleFullscreen(); }}>
      <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d={active ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'} />
      </svg>
    </button>
  );
}
