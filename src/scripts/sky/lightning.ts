/**
 * Seeded, silent lightning scheduler for the approved #1545 rendering.
 * The renderer supplies its monotonic frame timestamp in milliseconds
 * (the same clock for startMs and nowMs). No timers, DOM or audio.
 */
export function createLightning(seed: number, startMs = 0) {
  let randomState = seed >>> 0;
  const random = () => {
    randomState = (Math.imul(1664525, randomState) + 1013904223) >>> 0;
    return randomState / 4294967296;
  };

  let last = startMs;
  let next = startMs + 3000;
  let flash = 0;
  let bx = .5;
  let bs = 0;

  return {
    /** Storm and rain are the reference ST and RN intensities (0..1). */
    update(nowMs: number, storm: number, rain: number) {
      const dt = Math.max(0, Math.min(.1, (nowMs - last) / 1000));
      last = nowMs;

      if (storm > .8 && rain > .3 && nowMs > next) {
        flash = 1;
        bx = .15 + random() * .7;
        bs = random() * 50;
        next = nowMs + (1800 + random() * 4500) / rain;
      }

      flash *= Math.pow(.02, dt);
      const fl = flash > .05 ? flash * (.6 + .4 * Math.sin(nowMs * .09)) : 0;
      return { FL: fl, BX: bx, BS: bs };
    },
  };
}
