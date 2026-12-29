/**
 * Full screen for study screens (Christian, 2026-12-06): one round icon button that hides everything but the page.
 * Plain functions so they can be unit tested; the Astro pages use them through fullscreen-button.ts and the React
 * islands through FullscreenButton.tsx. The button shows only where the browser can do it (iPhone Safari cannot).
 */
export const FULLSCREEN_LABEL = 'Full screen';
export const EXIT_FULLSCREEN_LABEL = 'Exit full screen';

/** True when the page may enter full screen. */
export function fullscreenAvailable(doc: Document = document): boolean {
  return doc.fullscreenEnabled === true && typeof doc.documentElement.requestFullscreen === 'function';
}

/** True while the page is in full screen. */
export function fullscreenActive(doc: Document = document): boolean {
  return doc.fullscreenElement != null;
}

/** The accessible name for the current state. */
export function fullscreenLabel(active: boolean): string {
  return active ? EXIT_FULLSCREEN_LABEL : FULLSCREEN_LABEL;
}

/** Enters or leaves full screen. A refusal (the browser said no) leaves the page as it was. */
export async function toggleFullscreen(doc: Document = document): Promise<void> {
  try {
    if (fullscreenActive(doc)) await doc.exitFullscreen();
    else await doc.documentElement.requestFullscreen();
  } catch {
    // Refused by the browser: nothing to do, the button stays as it was.
  }
}

/** Calls `onChange` with the current state whenever it changes (the Esc key too); returns the stop function. */
export function watchFullscreen(onChange: (active: boolean) => void, doc: Document = document): () => void {
  const handler = () => onChange(fullscreenActive(doc));
  doc.addEventListener('fullscreenchange', handler);
  return () => doc.removeEventListener('fullscreenchange', handler);
}

/** Wires a server-rendered button: shows it when supported, toggles on click, keeps label and aria-pressed in sync. */
export function bindFullscreenButton(button: HTMLElement, doc: Document = document): () => void {
  if (!fullscreenAvailable(doc)) {
    button.hidden = true;
    return () => {};
  }
  const sync = (active: boolean) => {
    button.setAttribute('aria-pressed', String(active));
    button.setAttribute('aria-label', fullscreenLabel(active));
    button.querySelector<HTMLElement>('[data-fs-expand]')?.classList.toggle('hidden', active);
    button.querySelector<HTMLElement>('[data-fs-collapse]')?.classList.toggle('hidden', !active);
  };
  const click = () => { void toggleFullscreen(doc); };
  button.hidden = false;
  sync(fullscreenActive(doc));
  button.addEventListener('click', click);
  const stop = watchFullscreen(sync, doc);
  return () => {
    button.removeEventListener('click', click);
    stop();
  };
}
