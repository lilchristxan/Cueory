/**
 * The About page's moving background (src/pages/about.astro): a silent, looping film of the lagoon behind the page.
 *
 * The page ships only the still picture (the video's poster). This script adds the film, and only when the visitor has
 * not asked for less motion or less data. A button on the page pauses and restarts it (moving pictures that run longer
 * than five seconds need one). If the film cannot load or play, the still picture simply stays.
 */

export interface LagoonSettings {
  /** The visitor's device asks for reduced motion. */
  reducedMotion: boolean;
  /** The visitor's browser asks pages to save data. */
  saveData: boolean;
}

/** Whether the film may load and play by itself. */
export function lagoonMayPlay({ reducedMotion, saveData }: LagoonSettings): boolean {
  return !reducedMotion && !saveData;
}

/**
 * How long after the page has finished loading the film starts. The page's own words, fonts and scripts come first; the
 * still picture is the film's first frame, so the water simply begins to move.
 */
export const LAGOON_START_DELAY_MS = 2500;

export const LAGOON_PAUSE_LABEL = 'pause the background animation';
export const LAGOON_PLAY_LABEL = 'play the background animation';

/** The button's accessible name for the film's state. */
export function lagoonToggleLabel(playing: boolean): string {
  return playing ? LAGOON_PAUSE_LABEL : LAGOON_PLAY_LABEL;
}

export function startLagoon(doc: Document = document): void {
  const video = doc.querySelector<HTMLVideoElement>('[data-lagoon-video]');
  const toggle = doc.querySelector<HTMLButtonElement>('[data-lagoon-toggle]');
  const src = video?.dataset.src;
  if (!video || !toggle || !src) return;

  const view = doc.defaultView;
  const connection = (view?.navigator as (Navigator & { connection?: { saveData?: boolean } }) | undefined)?.connection;
  const settings: LagoonSettings = {
    reducedMotion: view?.matchMedia('(prefers-reduced-motion: reduce)').matches ?? true,
    saveData: connection?.saveData === true,
  };
  if (!lagoonMayPlay(settings)) return;

  const show = (playing: boolean) => {
    toggle.dataset.lagoonState = playing ? 'playing' : 'paused';
    toggle.setAttribute('aria-label', lagoonToggleLabel(playing));
  };

  video.addEventListener('playing', () => {
    toggle.hidden = false;
    show(true);
  });
  video.addEventListener('pause', () => show(false));
  toggle.addEventListener('click', () => {
    if (video.paused) void video.play().catch(() => show(false));
    else video.pause();
  });

  const begin = () => {
    video.muted = true;
    video.src = src;
    // A refused or failed start leaves the still picture in place.
    void video.play().catch(() => undefined);
  };
  const wait = () => view?.setTimeout(begin, LAGOON_START_DELAY_MS);
  if (doc.readyState === 'complete') wait();
  else view?.addEventListener('load', wait, { once: true });
}
