/**
 * The home page's anatomy lab teaser (Christian's approved rendering, 2026-11-28): a picture of the skeleton that turns
 * while its bones spread apart onto a flat board and come back together, with the lab's "spread structures apart"
 * slider under it. The slider moves by itself until someone touches it; after that it is theirs.
 *
 * The motion is a sheet of 37 pictures (6 across, 7 down), one per slider step, drawn ahead of time from the lab's own
 * model: no 3D code loads on the home page. This file holds the plain logic (unit tested) and the small wiring.
 */

/** The slider runs 0 (together) to 36 (fully spread): one picture per step. */
export const LAST_STEP = 36;
/** The sheet's grid. */
export const SHEET_COLUMNS = 6;
export const SHEET_ROWS = 7;
/** One step every 110 ms, and a rest of 12 ticks at each end. */
export const TICK_MS = 110;
export const REST_TICKS = 12;

export interface Sweep {
  step: number;
  direction: 1 | -1;
  rest: number;
}

export const SWEEP_START: Sweep = { step: 0, direction: 1, rest: 0 };

/** The automatic motion, one tick on: out to the last step, a rest, back to the first, a rest, and again. */
export function advance(sweep: Sweep): Sweep {
  if (sweep.rest > 0) return { ...sweep, rest: sweep.rest - 1 };
  const step = Math.max(0, Math.min(LAST_STEP, sweep.step + sweep.direction));
  if (step === 0 || step === LAST_STEP) return { step, direction: sweep.direction === 1 ? -1 : 1, rest: REST_TICKS };
  return { step, direction: sweep.direction, rest: 0 };
}

/** Where the sheet sits so that one step's picture shows, as a share of the sheet's own size (percent). */
export function sheetOffset(step: number): { x: number; y: number } {
  const whole = Math.max(0, Math.min(LAST_STEP, Math.round(step)));
  return {
    x: -((whole % SHEET_COLUMNS) / SHEET_COLUMNS) * 100,
    y: -(Math.floor(whole / SHEET_COLUMNS) / SHEET_ROWS) * 100,
  };
}

/** What a screen reader hears for a step: how far along the slider is. */
export function stepText(step: number): string {
  return `${Math.round((step / LAST_STEP) * 100)}%`;
}

/** Wires every teaser on the page. Safe to call when there is none. */
export function startLabTease(root: ParentNode = document): void {
  for (const section of root.querySelectorAll<HTMLElement>('[data-labtease]')) {
    // Two sheets, tall and wide: the styles display one of them, and both follow the slider.
    const sheets = [...section.querySelectorAll<HTMLElement>('[data-labtease-sheet]')];
    const slider = section.querySelector<HTMLInputElement>('[data-labtease-slider]');
    if (sheets.length === 0 || !slider) continue;

    const show = (step: number) => {
      const { x, y } = sheetOffset(step);
      for (const sheet of sheets) sheet.style.transform = `translate(${x}%, ${y}%)`;
      slider.value = String(step);
      slider.setAttribute('aria-valuetext', stepText(step));
    };

    let sweep = SWEEP_START;
    let timer: number | null = null;
    let taken = false;
    const pause = () => {
      if (timer !== null) window.clearInterval(timer);
      timer = null;
    };
    const play = () => {
      if (taken || timer !== null) return;
      timer = window.setInterval(() => {
        sweep = advance(sweep);
        show(sweep.step);
      }, TICK_MS);
    };
    const takeOver = () => {
      taken = true;
      section.dataset.labtease = 'yours';
      pause();
    };

    slider.addEventListener('pointerdown', takeOver);
    slider.addEventListener('keydown', takeOver);
    slider.addEventListener('input', () => {
      takeOver();
      show(Number(slider.value));
    });
    show(0);

    // Nothing moves by itself for someone who asked for less motion; the slider still works.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) continue;
    // It only runs while it is on screen.
    new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) play();
        else pause();
      }
    }).observe(section);
  }
}
