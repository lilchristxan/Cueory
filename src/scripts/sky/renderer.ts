import { createLightning } from './lightning';
import { fragmentShader, vertexShader } from './glsl/index';
import { screenX, screenY, type SkyState } from './types';

const scalarNames = ['T', 'SA', 'SX', 'SY', 'MA', 'MX', 'MY', 'CL', 'ST', 'RN', 'SN', 'HL', 'FL', 'BX', 'BS', 'HR'] as const;
const frameInterval = 1000 / 30;

type LightningFrame = { FL: number; BX: number; BS: number };
const noLightning: LightningFrame = { FL: 0, BX: 0.5, BS: 0 };

type Options = {
  /** Mount switches to its still CSS fallback on a lost context or preference change. */
  onFallback?: () => void;
  /** Optional repeatable seed for preview tests; production defaults to the UTC day. */
  lightningSeed?: number;
};

export function skyUniforms(state: SkyState, elapsedSeconds: number, lightning = noLightning): Record<typeof scalarNames[number], number> {
  return {
    T: elapsedSeconds,
    SA: state.sun.altitudeDeg, SX: screenX(state.sun.azimuthDeg), SY: screenY(state.sun.altitudeDeg),
    MA: state.moon.altitudeDeg, MX: screenX(state.moon.azimuthDeg), MY: screenY(state.moon.altitudeDeg),
    CL: state.weather.cloud, ST: state.weather.storm, RN: state.weather.rain,
    SN: state.weather.snow, HL: state.weather.hail,
    FL: lightning.FL, BX: lightning.BX, BS: lightning.BS, HR: state.dayFraction,
  };
}

export function backingSize(width: number, height: number, dpr: number): [number, number] {
  const scale = Math.min(dpr || 1, 2);
  return [Math.max(0, Math.round(width * scale)), Math.max(0, Math.round(height * scale))];
}

/** True when the browser reports a software rasterizer (SwiftShader, llvmpipe, a "software" GL). */
export function isSoftwareRenderer(gl: WebGLRenderingContext): boolean {
  try {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
    return /swiftshader|llvmpipe|softpipe|software/i.test(name);
  } catch {
    return false;
  }
}

/** The longest a full-size frame may take, in milliseconds. Well above a 30 fps frame, so only a struggling device stops. */
export const SLOW_FRAME_MS = 100;
/** Past this no second try is needed: a page that is only busy does not look this slow. */
const FAR_TOO_SLOW_MS = 4 * SLOW_FRAME_MS;
/** The sky is timed again when it has to draw this many times the pixels it was last timed for. */
const LARGE_GROWTH = 1.5;

/** True when the browser hides the real graphics chip: WebKit answers "Apple GPU" on every machine, software ones too. */
export function hidesRenderer(gl: WebGLRenderingContext): boolean {
  try {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return info !== null && /^apple gpu$/i.test(String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)).trim());
  } catch {
    return false;
  }
}

/**
 * Times a quarter-size frame and scales it up. Reading one pixel back makes the browser finish the drawing first. The
 * faster of two tries counts, so a page that is only busy loading is not mistaken for a slow device; a first try far over
 * the limit settles it, so a very slow device is not held up twice.
 */
export function drawsTooSlowly(gl: WebGLRenderingContext, draw: (width: number, height: number) => void, width: number, height: number, now = () => performance.now()): boolean {
  if (width <= 0 || height <= 0) return false;
  const [w, h] = [Math.max(1, Math.round(width / 2)), Math.max(1, Math.round(height / 2))];
  const pixel = new Uint8Array(4);
  const once = (pw: number, ph: number) => {
    const start = now();
    draw(pw, ph);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    return now() - start;
  };
  // The first draw also finishes compiling the shader, so it is one pixel and not timed.
  once(1, 1);
  const first = once(w, h) * 4;
  if (first <= SLOW_FRAME_MS) return false;
  return first > FAR_TOO_SLOW_MS || once(w, h) * 4 > SLOW_FRAME_MS;
}

function compile(gl: WebGLRenderingContext, kind: number, source: string): WebGLShader | null {
  const shader = gl.createShader(kind);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
}

function link(gl: WebGLRenderingContext): WebGLProgram | null {
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexShader);
  if (!vertex) return null;
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentShader);
  if (!fragment) {
    gl.deleteShader(vertex);
    return null;
  }
  const program = gl.createProgram();
  if (program) {
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
  }
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!program) return null;
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  gl.deleteProgram(program);
  return null;
}

/**
 * Starts the renderer. Returns null if it cannot start (use the still fallback),
 * otherwise returns a disposer. The caller owns the canvas and fallback CSS.
 * No animation or frame callbacks while hidden; context loss ends this instance.
 */
export function createSkyRenderer(canvas: HTMLCanvasElement, getState: () => SkyState, options: Options = {}): (() => void) | null {
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const connection = (navigator as Navigator & { connection?: EventTarget & { saveData?: boolean } }).connection;
  if (motion.matches || connection?.saveData) return null;

  let gl: WebGLRenderingContext | null;
  try {
    gl = canvas.getContext('webgl', {
      antialias: false,
      premultipliedAlpha: false,
      // A software rasterizer (SwiftShader, llvmpipe) cannot run this full-screen shader without starving the page, so
      // the browser refuses the context and the still sky stays.
      failIfMajorPerformanceCaveat: true,
    });
  } catch {
    return null;
  }
  if (!gl || gl.isContextLost()) return null;
  // Software rasterizers also pass failIfMajorPerformanceCaveat in some builds, so check the reported renderer too.
  if (isSoftwareRenderer(gl)) return null;
  const context = gl;
  const program = link(context);
  if (!program) return null;
  const buffer = context.createBuffer();
  const attribute = context.getAttribLocation(program, 'a');
  if (!buffer || attribute < 0) {
    if (buffer) context.deleteBuffer(buffer);
    context.deleteProgram(program);
    return null;
  }
  context.useProgram(program);
  context.bindBuffer(context.ARRAY_BUFFER, buffer);
  context.bufferData(context.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), context.STATIC_DRAW);
  context.enableVertexAttribArray(attribute);
  context.vertexAttribPointer(attribute, 2, context.FLOAT, false, 0, 0);
  const resolution = context.getUniformLocation(program, 'R');
  const uniforms = scalarNames.map((name) => context.getUniformLocation(program, name));

  let active = true;
  let request: number | null = null;
  let lastDraw: number | null = null;
  let elapsed = 0;
  const lightning = createLightning(options.lightningSeed ?? Math.floor(Date.now() / 86400000), 0);
  // ResizeObserver only invalidates measurements. Never resize the drawing
  // buffer or touch the viewport from an observer callback while hidden.
  let sizeDirty = true;
  let lastDpr = NaN;
  let viewportWidth = -1;
  let viewportHeight = -1;
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
    if (active) sizeDirty = true;
  });
  const resize = () => {
    if (!active || document.hidden) return;
    const dpr = window.devicePixelRatio;
    let bufferChanged = false;
    if (!observer || sizeDirty || dpr !== lastDpr) {
      const rect = canvas.getBoundingClientRect();
      const [width, height] = backingSize(rect.width, rect.height, dpr);
      bufferChanged = canvas.width !== width || canvas.height !== height;
      if (bufferChanged) {
        canvas.width = width;
        canvas.height = height;
      }
      sizeDirty = false;
      lastDpr = dpr;
    }
    // A browser may allocate a smaller drawing buffer than requested.
    // gl_FragCoord and R must describe the same actual pixel grid. Treat a
    // zero-sized CSS canvas as empty even if the driver allocates 1 pixel.
    const width = canvas.width > 0 && canvas.height > 0 ? context.drawingBufferWidth : 0;
    const height = canvas.width > 0 && canvas.height > 0 ? context.drawingBufferHeight : 0;
    if (bufferChanged || viewportWidth !== width || viewportHeight !== height) {
      context.viewport(0, 0, width, height);
      viewportWidth = width;
      viewportHeight = height;
    }
  };
  observer?.observe(canvas);
  resize();

  function draw(width: number, height: number) {
    const state = getState();
    const values = skyUniforms(state, elapsed, lightning.update(elapsed * 1000, state.weather.storm, state.weather.rain));
    context.uniform2f(resolution, width, height);
    scalarNames.forEach((name, index) => context.uniform1f(uniforms[index] ?? null, values[name]));
    context.drawArrays(context.TRIANGLES, 0, 3);
  }

  const mustTime = hidesRenderer(context);
  /** How many pixels the last timing was for; 0 until the canvas has been timed. */
  let timedPixels = 0;
  /**
   * False when a browser that hides its chip draws too slowly here. A page opened in a background tab has no size yet, so
   * it is timed on its first visible frame; a window that has grown a lot since is timed again.
   */
  function fastEnough(): boolean {
    const pixels = Math.max(0, viewportWidth) * Math.max(0, viewportHeight);
    if (!mustTime || pixels === 0 || (timedPixels > 0 && pixels < timedPixels * LARGE_GROWTH)) return true;
    timedPixels = pixels;
    const slow = drawsTooSlowly(context, (width, height) => {
      context.viewport(0, 0, width, height);
      draw(width, height);
    }, viewportWidth, viewportHeight);
    context.viewport(0, 0, viewportWidth, viewportHeight);
    return !slow;
  }
  if (!fastEnough()) {
    active = false;
    observer?.disconnect();
    context.deleteBuffer(buffer);
    context.deleteProgram(program);
    return null;
  }

  function schedule() {
    if (active && !document.hidden && request === null) request = requestAnimationFrame(frame);
  }

  function frame(now: number) {
    request = null;
    if (!active || document.hidden) return;
    if (context.isContextLost()) {
      fallback();
      return;
    }
    if (lastDraw === null || now - lastDraw >= frameInterval) {
      // Like the reference, limit time steps after stalls; hidden time never advances.
      if (lastDraw !== null) elapsed += Math.min(0.1, (now - lastDraw) / 1000);
      lastDraw = now;
      // DPR can change when moving a window to another display.
      resize();
      if (!fastEnough()) {
        fallback();
        return;
      }
      if (viewportWidth > 0 && viewportHeight > 0) draw(viewportWidth, viewportHeight);
    }
    schedule();
  }

  function visibility() {
    if (document.hidden) {
      if (request !== null) cancelAnimationFrame(request);
      request = null;
      lastDraw = null;
    } else {
      sizeDirty = true;
      schedule();
    }
  }

  function dispose() {
    if (!active) return;
    active = false;
    if (request !== null) cancelAnimationFrame(request);
    request = null;
    observer?.disconnect();
    document.removeEventListener('visibilitychange', visibility);
    canvas.removeEventListener('webglcontextlost', fallback);
    motion.removeEventListener('change', preferences);
    connection?.removeEventListener('change', preferences);
    if (!context.isContextLost()) {
      context.deleteBuffer(buffer);
      context.deleteProgram(program);
    }
  }

  function fallback() {
    if (!active) return;
    dispose();
    options.onFallback?.();
  }

  function preferences() {
    if (motion.matches || connection?.saveData) fallback();
  }

  document.addEventListener('visibilitychange', visibility);
  canvas.addEventListener('webglcontextlost', fallback);
  motion.addEventListener('change', preferences);
  connection?.addEventListener('change', preferences);
  schedule();
  return dispose;
}
