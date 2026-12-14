/**
 * W14: the home-only canvas lifecycle. The renderer owns the frame loop, DPR,
 * state and uniforms. The mount owns the element and accessibility preferences.
 * W10/W12/W13 supply the adapters once their interfaces land.
 */
export interface SkyMountAdapters {
  /** Keep the still background current, including while the canvas is visible. */
  showFallback?: (root: HTMLElement) => void;
  /** Return a disposer on success, or undefined when WebGL cannot start. */
  startRenderer?: (canvas: HTMLCanvasElement) => (() => void) | undefined;
}

type Connection = EventTarget & { readonly saveData?: boolean };

export function mountSky(
  root: HTMLElement,
  adapters: SkyMountAdapters,
  motion: MediaQueryList,
  connection?: Connection,
): () => void {
  let canvas: HTMLCanvasElement | undefined;
  let disposeRenderer: (() => void) | undefined;
  let contextLost = false;

  function stop() {
    const old = canvas;
    canvas = undefined;
    old?.removeEventListener('webglcontextlost', loseContext);
    try {
      disposeRenderer?.();
    } finally {
      disposeRenderer = undefined;
      old?.remove();
    }
  }

  function loseContext() {
    contextLost = true;
    stop();
    adapters.showFallback?.(root);
  }

  function sync() {
    adapters.showFallback?.(root);
    if (motion.matches || connection?.saveData || contextLost || !adapters.startRenderer) {
      stop();
      return;
    }
    if (canvas) return;
    const candidate = root.ownerDocument.createElement('canvas');
    candidate.setAttribute('aria-hidden', 'true');
    candidate.hidden = true;
    candidate.addEventListener('webglcontextlost', loseContext);
    canvas = candidate;
    root.append(candidate);
    try {
      const dispose = adapters.startRenderer(candidate);
      if (!dispose || contextLost) {
        dispose?.();
        stop();
        return;
      }
      disposeRenderer = dispose;
      candidate.hidden = false;
    } catch {
      // A missing context or failed shader must never hide the still sky.
      stop();
    }
  }

  motion.addEventListener('change', sync);
  connection?.addEventListener('change', sync);
  sync();

  return () => {
    motion.removeEventListener('change', sync);
    connection?.removeEventListener('change', sync);
    stop();
  };
}

export function initSkyBackground(adapters: SkyMountAdapters = {}): void {
  const root = document.querySelector<HTMLElement>('[data-sky-background]');
  if (!root) return;
  const connection = (navigator as Navigator & { connection?: Connection }).connection;
  const dispose = mountSky(root, adapters, window.matchMedia('(prefers-reduced-motion: reduce)'), connection);
  window.addEventListener('pagehide', (event) => {
    if (!event.persisted) dispose();
  });
}
