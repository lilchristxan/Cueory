/**
 * The home page's anatomy lab teaser (Christian's approved rendering, 2026-11-28): a picture of the skeleton that turns
 * while its bones spread apart onto a flat board and come back together, with the lab's "spread structures apart"
 * slider under it. The slider moves by itself until someone touches it; after that it is theirs.
 *
 * The motion is 37 pictures, one per slider step, drawn ahead of time from the lab's own model
 * (scripts/render-home-anatomy.mjs): no 3D code loads on the home page. Each picture is its own small file, in sets of
 * two sizes per orientation (public/images/home/anatomy-spread/), and one is shown at a time. This file holds the plain
 * logic (unit tested) and the small wiring.
 */

/** The slider runs 0 (together) to 36 (fully spread): one picture per step. */
export const LAST_STEP = 36;
/** One step every 110 ms, and a rest of 12 ticks at each end. */
export const TICK_MS = 110;
export const REST_TICKS = 12;

export type Orientation = 'wide' | 'tall';

/** One size of one orientation's 37 pictures. */
export interface FrameSet {
  orientation: Orientation;
  /** The folder under /images/home/anatomy-spread/, e.g. "wide-3840". */
  name: string;
  width: number;
  height: number;
}

/** The screens that show the wide pictures: the same test the page's <picture> uses to pick the first one. */
export const WIDE_MIN_WIDTH = 40;
export const WIDE_MEDIA = `(orientation: landscape), (min-width: ${WIDE_MIN_WIDTH}em)`;

export const FRAME_ROOT = '/images/home/anatomy-spread';
export const WIDE_SETS: readonly [FrameSet, FrameSet] = [
  { orientation: 'wide', name: 'wide-1920', width: 1920, height: 1066 },
  { orientation: 'wide', name: 'wide-3840', width: 3840, height: 2131 },
];
export const TALL_SETS: readonly [FrameSet, FrameSet] = [
  { orientation: 'tall', name: 'tall-1080', width: 1080, height: 1350 },
  { orientation: 'tall', name: 'tall-2160', width: 2160, height: 2700 },
];
/** The big set is for a stage that needs more than this many times the small set's width, in device pixels. */
export const UPGRADE_RATIO = 1.15;
/** ...and never on a stage narrower than this many CSS pixels (a phone on its side stays on the small set). */
export const BIG_MIN_CSS_WIDTH = 1000;

/** Frames are named by step, two digits: 00 to 36. */
export function frameName(step: number): string {
  const whole = Math.max(0, Math.min(LAST_STEP, Math.round(step)));
  return String(whole).padStart(2, '0');
}

export function frameUrl(set: FrameSet, step: number): string {
  return `${FRAME_ROOT}/${set.name}/${frameName(step)}.webp`;
}

export interface SetChoice {
  orientation: Orientation;
  /** The stage's rendered width in CSS pixels. */
  stageWidth: number;
  devicePixelRatio: number;
  /** navigator.connection.saveData */
  saveData: boolean;
}

/** Which set to fetch: the big one only for a wide enough, sharp enough screen, and never when data saving is on. */
export function chooseSet({ orientation, stageWidth, devicePixelRatio, saveData }: SetChoice): FrameSet {
  const [small, big] = orientation === 'wide' ? WIDE_SETS : TALL_SETS;
  if (saveData) return small;
  const width = Number.isFinite(stageWidth) ? stageWidth : 0;
  const ratio = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  if (width < (orientation === 'wide' ? BIG_MIN_CSS_WIDTH : 0)) return small;
  return width * ratio > small.width * UPGRADE_RATIO ? big : small;
}

/** The order frames are fetched in: step order, the first one (already on the page in the small set) included. */
export function loadOrder(): number[] {
  return Array.from({ length: LAST_STEP + 1 }, (_, step) => step);
}

/** Which steps have a picture ready to show (fetched and decoded), and which failed to load. */
export class Readiness {
  private readonly ready = new Set<number>();
  private readonly failed = new Set<number>();

  markReady(step: number): void {
    this.ready.add(step);
    this.failed.delete(step);
  }

  markFailed(step: number): void {
    if (!this.ready.has(step)) this.failed.add(step);
  }

  isReady(step: number): boolean {
    return this.ready.has(step);
  }

  /** True once the step has loaded or has failed for good (it is then passed over, not waited for). */
  isSettled(step: number): boolean {
    return this.ready.has(step) || this.failed.has(step);
  }

  get readyCount(): number {
    return this.ready.size;
  }
}

/** The automatic sweep's next position, or null to wait: it only moves onto a step whose picture is ready. */
export function nextSweep(sweep: Sweep, readiness: Readiness): Sweep | null {
  const next = advance(sweep);
  if (next.step !== sweep.step && !readiness.isSettled(next.step)) return null;
  return next;
}

/** What to show for a step a person chose: the step itself once it is ready, otherwise keep waiting (null). */
export function stepToShow(step: number, readiness: Readiness): number | null {
  const whole = Math.max(0, Math.min(LAST_STEP, Math.round(step)));
  return readiness.isReady(whole) ? whole : null;
}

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

/** What a screen reader hears for a step: how far along the slider is. */
export function stepText(step: number): string {
  return `${Math.round((step / LAST_STEP) * 100)}%`;
}

/** The same test the styles use to show the wide pictures (global.css, .labtease-stage). */

/** The pictures start coming when the section is within this many CSS pixels of the screen. */
const NEAR_SCREEN = 600;

/** Loads one picture and decodes it, so showing it later cannot flicker. Resolves false when it fails. */
async function fetchFrame(url: string): Promise<boolean> {
  const picture = new Image();
  picture.decoding = 'async';
  picture.src = url;
  try {
    await picture.decode();
    return true;
  } catch {
    return false;
  }
}

/**
 * Waits until a picture can be shown without a flicker: decode() where it works, the load event where it does not
 * (Firefox can leave decode() unsettled for a hidden picture). Resolves false when the picture fails to load.
 */
export function pictureReady(img: HTMLImageElement): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      img.removeEventListener('load', onLoad);
      img.removeEventListener('error', onError);
      resolve(ok);
    };
    const onLoad = () => finish(true);
    const onError = () => finish(false);
    img.addEventListener('load', onLoad);
    img.addEventListener('error', onError);
    img.decode().then(() => finish(true), () => {
      // A refused decode() is not a failed picture: wait for load or error instead.
      if (img.complete && img.naturalWidth > 0) finish(true);
    });
  });
}

/** Wires every teaser on the page. Safe to call when there is none. */
export function startLabTease(root: ParentNode = document): void {
  for (const section of root.querySelectorAll<HTMLElement>('[data-labtease]')) {
    const stage = section.querySelector<HTMLElement>('.labtease-stage');
    const slider = section.querySelector<HTMLInputElement>('[data-labtease-slider]');
    const firsts = [...section.querySelectorAll<HTMLImageElement>('[data-labtease-frame]')];
    if (!stage || firsts.length === 0 || !slider) continue;

    const wideQuery = window.matchMedia(WIDE_MEDIA);
    const orientation = (): Orientation => (wideQuery.matches ? 'wide' : 'tall');

    // The page's <picture> shows the first picture, chosen by orientation, so the orientation not on show is never
    // fetched. The script never touches that <img> or its <source> (changing them made Safari fetch the other
    // orientation and left Firefox stuck on step 1). Two fresh pictures of its own take turns: the one on screen and
    // the one being got ready behind it. The first swap hides the page's picture for good.
    const first = firsts[0]!;
    const anchor = first.parentElement instanceof HTMLPictureElement ? first.parentElement : first;
    const makeSpare = () => {
      // A fresh element with the first picture's other attributes. Not a clone: WebKit starts fetching a cloned
      // <img>'s src the moment it is cloned, and outside its <picture> that src is the other orientation's picture.
      const img = document.createElement('img');
      const skip = new Set(['src', 'srcset', 'loading', 'data-labtease-frame']);
      for (const { name, value } of Array.from(first.attributes)) if (!skip.has(name)) img.setAttribute(name, value);
      img.hidden = true;
      return img;
    };
    const spareA = makeSpare();
    const spareB = makeSpare();
    anchor.after(spareA, spareB);
    let front: HTMLImageElement = first;
    let back: HTMLImageElement = spareA;

    const pickSet = () =>
      chooseSet({
        orientation: orientation(),
        stageWidth: stage.getBoundingClientRect().width,
        devicePixelRatio: window.devicePixelRatio,
        saveData: (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true,
      });
    let set = pickSet();
    let readiness = new Readiness();
    let started = false;
    let generation = 0;
    let shown = 0;
    let wanted = 0;
    let swapping = false;

    /** Puts the step's picture on screen: it is decoded in the spare picture first, then the two swap places. */
    const present = async (step: number) => {
      const mine = generation;
      swapping = true;
      back.src = frameUrl(set, step);
      const ok = await pictureReady(back);
      swapping = false;
      if (!ok || mine !== generation) return;
      back.hidden = false;
      if (front === first) {
        // The page's picture (and its <picture>) leaves for good; the two spares take turns from here.
        first.hidden = true;
        front = back;
        back = back === spareA ? spareB : spareA;
      } else {
        front.hidden = true;
        [front, back] = [back, front];
      }
      shown = step;
      // Something newer was asked for while this one was decoding.
      if (wanted !== shown && readiness.isReady(wanted)) void present(wanted);
    };

    const show = (step: number) => {
      wanted = step;
      slider.value = String(step);
      slider.setAttribute('aria-valuetext', stepText(step));
      const target = stepToShow(step, readiness);
      if (target !== null && target !== shown && !swapping) void present(target);
    };

    /** Fetches the pictures in step order, a few at a time, and shows a waiting one the moment it arrives. */
    const load = async () => {
      const mine = generation;
      const order = loadOrder();
      let cursor = 0;
      const worker = async () => {
        while (mine === generation) {
          const step = order[cursor++];
          if (step === undefined) return;
          const ok = await fetchFrame(frameUrl(set, step));
          if (mine !== generation) return;
          if (ok) readiness.markReady(step);
          else readiness.markFailed(step);
          if (ok && step === wanted && step !== shown && !swapping) void present(step);
        }
      };
      await Promise.all([worker(), worker()]);
    };

    const begin = () => {
      if (started) return;
      started = true;
      void load();
    };

    // A phone turned on its side switches orientation: the pictures for the new one are fetched from the start.
    wideQuery.addEventListener('change', () => {
      generation += 1;
      readiness = new Readiness();
      shown = 0;
      swapping = false;
      set = pickSet();
      if (started) {
        started = false;
        begin();
      }
    });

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
        const next = nextSweep(sweep, readiness);
        if (!next) return;
        sweep = next;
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
      begin();
      show(Number(slider.value));
    });
    slider.value = '0';
    slider.setAttribute('aria-valuetext', stepText(0));

    // The pictures come once the section is near the screen; the sweep only runs while it is on screen.
    new IntersectionObserver(
      (entries) => {
        for (const entry of entries) if (entry.isIntersecting) begin();
      },
      { rootMargin: [NEAR_SCREEN, 0, NEAR_SCREEN, 0].map((value) => `${value}px`).join(' ') },
    ).observe(section);

    // Nothing moves by itself for someone who asked for less motion; the slider still works.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) continue;
    new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          begin();
          play();
        } else pause();
      }
    }).observe(section);
  }
}
