import { afterEach, describe, expect, it, vi } from 'vitest';
import { assembleFragmentShader, fragmentShader, vertexShader } from '../../src/scripts/sky/glsl/index';
import { backingSize, drawsTooSlowly, hidesRenderer, isSoftwareRenderer, createSkyRenderer, skyUniforms } from '../../src/scripts/sky/renderer';
import { screenX, screenY, type SkyState } from '../../src/scripts/sky/types';

const state: SkyState = {
  sun: { altitudeDeg: 22.5, azimuthDeg: 110 },
  moon: { altitudeDeg: -9, azimuthDeg: 250, illuminatedFraction: 0.25, brightLimbAngleRad: 0.7 },
  weather: { cloud: 0.1, storm: 0.2, rain: 0.3, snow: 0.4, hail: 0.5 },
  dayFraction: 0.75, ink: 'dark',
};

describe('sky renderer reference mapping', () => {
  it('preserves the exact unclamped camera mapping', () => {
    expect(screenX(110)).toBeCloseTo(0.04);
    expect(screenX(180)).toBe(0.5);
    expect(screenX(250)).toBeCloseTo(0.96);
    expect(screenX(0)).toBeLessThan(0);
    expect(screenY(45)).toBe(1);
    expect(screenY(-9)).toBe(-0.2);
    expect(screenY(90)).toBe(2);
  });

  it('maps every scalar uniform in the approved reference', () => {
    expect(skyUniforms(state, 5, { FL: 0.8, BX: 0.6, BS: 12 })).toEqual({
      T: 5, SA: 22.5, SX: screenX(110), SY: 0.5,
      MA: -9, MX: screenX(250), MY: -0.2,
      CL: 0.1, ST: 0.2, RN: 0.3, SN: 0.4, HL: 0.5,
      FL: 0.8, BX: 0.6, BS: 12, HR: 0.75,
    });
    expect(skyUniforms(state, 0).FL).toBe(0);
  });

  it('rounds CSS dimensions and caps DPR at two', () => {
    expect(backingSize(390, 844, 3)).toEqual([780, 1688]);
    expect(backingSize(390.4, 844.3, 1.5)).toEqual([586, 1266]);
    expect(backingSize(0, 0, 2)).toEqual([0, 0]);
    expect(backingSize(10, 20, 0)).toEqual([10, 20]);
  });
});

describe('shader assembly', () => {
  it('uses the reference vertex attribute and all uniform names', () => {
    expect(vertexShader).toContain('attribute vec2 a;');
    expect(fragmentShader).toContain('uniform vec2 R;uniform float T,SA,SX,SY,MA,MX,MY,CL,ST,RN,FL,BX,BS,HR,SN,HL;');
    expect(fragmentShader).toContain('col=1.-exp(-col*1.25);');
    expect(fragmentShader).toContain('(h1(gl_FragCoord.xy+T)-.5)/255.');
  });

  it('assembles the w4-w9 owner chunks directly, in compositing order', () => {
    const positions = ['col+=stars(uv,as,a);', 'vec2 S = vec2(SX * as, SY);', 'applyClouds(col, uv, as, P, d, glow, nt, sc, ds, sv)', 'col = applyLightning(col, uv, as, c);']
      .map((part) => fragmentShader.indexOf(part));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(fragmentShader).not.toContain('float z=1./(uv.y+.22);');
    expect(fragmentShader).toContain('vec2 S = vec2(SX * as, SY);');
    expect(fragmentShader).toContain('applyClouds(col, uv, as, P, d, glow, nt, sc, ds, sv)');
    expect(fragmentShader).toContain('col+=stars(uv,as,a);');
  });

  it('compiles every real chunk with no stub and declares every reference uniform', () => {
    expect(fragmentShader).toContain('vec3 applyLightning(');
    expect(fragmentShader).toContain('col = applyLightning(col, uv, as, c);');
    expect(fragmentShader).not.toContain('col+=FL*vec3(.75,.8,1.)*(.25+c*.9);');
    for (const name of ['R', 'T', 'SA', 'SX', 'SY', 'MA', 'MX', 'MY', 'CL', 'ST', 'RN', 'SN', 'HL', 'FL', 'BX', 'BS', 'HR']) {
      expect(fragmentShader).toMatch(new RegExp(`uniform [a-z0-9]+ [^;]*\\b${name}\\b`));
    }
    expect(f_main(fragmentShader)).toBe(1);
  });

  it('inserts declarations before main and composes bodies in order', () => {
    const shader = assembleFragmentShader({
      atmosphere: { declarations: '/* atmosphere helper */', body: '/* atmosphere body */' },
      stars: { body: '/* stars body */' },
      bodies: { body: '/* bodies body */' },
      clouds: { body: '/* clouds body */' },
      precipitation: { body: '/* precipitation body */' },
      lightning: { body: '/* lightning body */' },
    });
    const parts = ['/* atmosphere helper */', 'void main(){', '/* atmosphere body */',
      '/* stars body */', '/* bodies body */', '/* clouds body */',
      '/* precipitation body */', '/* lightning body */', 'col=1.-exp'];
    const positions = parts.map((part) => shader.indexOf(part));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });
});

const f_main = (source: string) => source.split('void main(){').length - 1;

function fixture() {
  let canvasSize = { width: 0, height: 0 };
  let bufferLimit = { width: Infinity, height: Infinity };
  const gl = {
    get drawingBufferWidth() { return Math.min(canvasSize.width, bufferLimit.width); },
    get drawingBufferHeight() { return Math.min(canvasSize.height, bufferLimit.height); },
    VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3, LINK_STATUS: 4,
    ARRAY_BUFFER: 5, STATIC_DRAW: 6, FLOAT: 7, TRIANGLES: 8,
    createShader: vi.fn(() => ({})), shaderSource: vi.fn(), compileShader: vi.fn(),
    getShaderParameter: vi.fn(() => true), deleteShader: vi.fn(),
    createProgram: vi.fn(() => ({})), attachShader: vi.fn(), linkProgram: vi.fn(),
    getProgramParameter: vi.fn(() => true), deleteProgram: vi.fn(), useProgram: vi.fn(),
    createBuffer: vi.fn(() => ({})), getAttribLocation: vi.fn(() => 0),
    deleteBuffer: vi.fn(), bindBuffer: vi.fn(), bufferData: vi.fn(),
    enableVertexAttribArray: vi.fn(), vertexAttribPointer: vi.fn(),
    getUniformLocation: vi.fn((_program: unknown, name: string) => name),
    uniform1f: vi.fn(), uniform2f: vi.fn(), viewport: vi.fn(),
    drawArrays: vi.fn(), isContextLost: vi.fn(() => false),
  };
  const canvas = Object.assign(new EventTarget(), {
    width: 0, height: 0, getContext: vi.fn((): typeof gl | null => gl),
    getBoundingClientRect: vi.fn(() => ({ width: 390, height: 844 })),
  });
  canvasSize = canvas;
  const setBufferLimit = (width: number, height: number) => { bufferLimit = { width, height }; };
  const document = Object.assign(new EventTarget(), { hidden: false });
  const motion = Object.assign(new EventTarget(), { matches: false });
  const connection = Object.assign(new EventTarget(), { saveData: false });
  let next = 0;
  const callbacks = new Map<number, FrameRequestCallback>();
  const disconnect = vi.fn();
  vi.stubGlobal('document', document);
  const window = { devicePixelRatio: 3, matchMedia: () => motion };
  vi.stubGlobal('window', window);
  vi.stubGlobal('navigator', { connection });
  let resizeCallback: (() => void) | undefined;
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resizeCallback = callback; }
    observe = vi.fn();
    disconnect = disconnect;
  });
  const invalidateSize = () => resizeCallback?.();
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callbacks.set(++next, callback);
    return next;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => callbacks.delete(id));
  const tick = (time: number) => {
    const frames = [...callbacks.values()];
    callbacks.clear();
    for (const callback of frames) callback(time);
  };
  const getState = vi.fn(() => state);
  const onFallback = vi.fn();
  const start = (options: { lightningSeed?: number } = {}) =>
    createSkyRenderer(canvas as unknown as HTMLCanvasElement, getState, { onFallback, ...options });
  return { gl, canvas, document, window, motion, connection, callbacks, disconnect, invalidateSize, setBufferLimit, tick, getState, onFallback, start };
}

afterEach(() => vi.unstubAllGlobals());

describe('renderer lifecycle', () => {
  it('draws one fullscreen triangle, caps frames and pauses/resumes without hidden time', () => {
    const f = fixture();
    const stop = f.start();
    expect(stop).not.toBeNull();
    expect(f.canvas.width).toBe(780);
    expect(f.canvas.height).toBe(1688);
    expect(f.gl.bufferData).toHaveBeenCalledWith(f.gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), f.gl.STATIC_DRAW);
    f.tick(0);
    f.tick(16);
    f.tick(34);
    expect(f.gl.drawArrays).toHaveBeenCalledTimes(2);
    expect(f.gl.drawArrays).toHaveBeenCalledWith(f.gl.TRIANGLES, 0, 3);
    expect(f.gl.uniform2f).toHaveBeenCalledWith('R', 780, 1688);
    expect(f.gl.uniform1f).toHaveBeenCalledWith('T', 0.034);
    f.document.hidden = true;
    f.document.dispatchEvent(new Event('visibilitychange'));
    expect(f.callbacks.size).toBe(0);
    f.tick(10000);
    expect(f.getState).toHaveBeenCalledTimes(2);
    f.document.hidden = false;
    f.document.dispatchEvent(new Event('visibilitychange'));
    f.tick(10000);
    expect(f.gl.drawArrays).toHaveBeenCalledTimes(3);
    expect(f.gl.uniform1f).toHaveBeenCalledWith('T', 0.034);
    stop?.();
    expect(f.callbacks.size).toBe(0);
    expect(f.disconnect).toHaveBeenCalledOnce();
    expect(f.gl.deleteBuffer).toHaveBeenCalledOnce();
    expect(f.gl.deleteProgram).toHaveBeenCalledOnce();
  });

  it('uses fallback on context loss and cleans up exactly once', () => {
    const f = fixture();
    const stop = f.start();
    f.gl.isContextLost.mockReturnValue(true);
    f.canvas.dispatchEvent(new Event('webglcontextlost'));
    f.canvas.dispatchEvent(new Event('webglcontextlost'));
    expect(f.onFallback).toHaveBeenCalledOnce();
    expect(f.callbacks.size).toBe(0);
    stop?.();
    expect(f.disconnect).toHaveBeenCalledOnce();
  });

  it('does not initialize WebGL under reduced motion or Save-Data', () => {
    const f = fixture();
    f.motion.matches = true;
    expect(f.start()).toBeNull();
    f.motion.matches = false;
    f.connection.saveData = true;
    expect(f.start()).toBeNull();
    expect(f.canvas.getContext).not.toHaveBeenCalled();
    expect(f.callbacks.size).toBe(0);
  });

  it('asks the browser to refuse a software rasterizer, so the still sky stays', () => {
    const f = fixture();
    expect(f.start()).not.toBeNull();
    expect(f.canvas.getContext).toHaveBeenCalledWith('webgl', expect.objectContaining({ failIfMajorPerformanceCaveat: true }));
  });

  it('detects software rasterizers by the reported renderer name', () => {
    const gl = (name: string | null) => ({
      getExtension: () => (name === null ? null : { UNMASKED_RENDERER_WEBGL: 1 }),
      getParameter: () => name,
    }) as unknown as WebGLRenderingContext;
    expect(isSoftwareRenderer(gl('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)'))).toBe(true);
    expect(isSoftwareRenderer(gl('llvmpipe (LLVM 15.0.7, 256 bits)'))).toBe(true);
    expect(isSoftwareRenderer(gl('ANGLE (Apple, Apple M2, OpenGL 4.1)'))).toBe(false);
    expect(isSoftwareRenderer(gl(null))).toBe(false);
  });

  describe('a browser that hides its graphics chip (WebKit says "Apple GPU" everywhere)', () => {
    /** The fixture's GL, reporting "Apple GPU" and taking `ms` for each quarter-size frame. */
    const hidden = (costs: number[]) => {
      const f = fixture();
      let clock = 0;
      const left = [...costs];
      vi.spyOn(performance, 'now').mockImplementation(() => clock);
      const readPixels = vi.fn(() => { clock += left.shift() ?? 0; });
      Object.assign(f.gl, {
        RGBA: 9, UNSIGNED_BYTE: 10,
        getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 1 }), getParameter: () => 'Apple GPU', readPixels,
      });
      return { ...f, readPixels };
    };
    afterEach(() => vi.restoreAllMocks());

    it('keeps the still sky when frames are slow, leaving nothing running', () => {
      const f = hidden([400, 200, 200]);
      expect(f.start()).toBeNull();
      expect(f.callbacks.size).toBe(0);
      expect(f.disconnect).toHaveBeenCalledOnce();
      expect(f.gl.deleteProgram).toHaveBeenCalledOnce();
      expect(f.onFallback).not.toHaveBeenCalled();
    });

    it('does not draw a second test frame when the first is far over the limit', () => {
      const f = hidden([400, 200, 3]);
      expect(f.start()).toBeNull();
      expect(f.readPixels).toHaveBeenCalledTimes(2);
    });

    it('times a page opened in a background tab on its first visible frame, and falls back when it is slow', () => {
      const f = hidden([400, 40, 40]);
      f.document.hidden = true;
      const stop = f.start();
      expect(stop).not.toBeNull();
      expect(f.readPixels).not.toHaveBeenCalled();
      f.document.hidden = false;
      f.document.dispatchEvent(new Event('visibilitychange'));
      f.tick(0);
      expect(f.readPixels).toHaveBeenCalledTimes(3);
      expect(f.onFallback).toHaveBeenCalledOnce();
      expect(f.callbacks.size).toBe(0);
      expect(f.gl.uniform2f).not.toHaveBeenCalledWith('R', 780, 1688);
      stop?.();
      expect(f.disconnect).toHaveBeenCalledOnce();
    });

    it('runs the sky in a background tab that turns out fast, timing it once', () => {
      const f = hidden([400, 3]);
      f.document.hidden = true;
      const stop = f.start();
      f.document.hidden = false;
      f.document.dispatchEvent(new Event('visibilitychange'));
      for (const time of [0, 34, 68]) f.tick(time);
      expect(f.readPixels).toHaveBeenCalledTimes(2);
      expect(f.gl.viewport).toHaveBeenLastCalledWith(0, 0, 780, 1688);
      expect(f.gl.uniform2f).toHaveBeenLastCalledWith('R', 780, 1688);
      expect(f.onFallback).not.toHaveBeenCalled();
      stop?.();
    });

    it('times again once after the window grows a lot, and not for a small change', () => {
      for (const [costs, falls] of [[[400, 3, 400, 3], false], [[400, 3, 400, 200], true]] as const) {
        const f = hidden([...costs]);
        const stop = f.start();
        f.tick(0);
        f.canvas.getBoundingClientRect.mockReturnValue({ width: 420, height: 900 });
        f.invalidateSize();
        f.tick(34);
        expect(f.readPixels).toHaveBeenCalledTimes(2);
        f.canvas.getBoundingClientRect.mockReturnValue({ width: 1440, height: 900 });
        f.invalidateSize();
        f.tick(68);
        f.tick(102);
        expect(f.readPixels).toHaveBeenCalledTimes(4);
        expect(f.onFallback).toHaveBeenCalledTimes(falls ? 1 : 0);
        expect(f.callbacks.size).toBe(falls ? 0 : 1);
        if (!falls) expect(f.gl.uniform2f).toHaveBeenLastCalledWith('R', 2880, 1800);
        stop?.();
        vi.restoreAllMocks();
      }
    });

    it('starts at full size when frames are fast, or only one try was slow', () => {
      for (const costs of [[400, 3], [400, 40, 3]]) {
        const f = hidden(costs);
        const stop = f.start();
        expect(stop).not.toBeNull();
        expect(f.gl.viewport).toHaveBeenLastCalledWith(0, 0, 780, 1688);
        f.tick(0);
        expect(f.gl.uniform2f).toHaveBeenLastCalledWith('R', 780, 1688);
        stop?.();
        vi.restoreAllMocks();
      }
    });

    it('never times a browser that names its chip, or an empty canvas', () => {
      const named = { getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 1 }), getParameter: () => 'ANGLE (Apple, Apple M2, OpenGL 4.1)' };
      expect(hidesRenderer(named as unknown as WebGLRenderingContext)).toBe(false);
      const draw = vi.fn();
      expect(drawsTooSlowly({} as WebGLRenderingContext, draw, 0, 800)).toBe(false);
      expect(draw).not.toHaveBeenCalled();
    });
  });

  it('falls back if WebGL is unavailable or shader compilation/linking fails', () => {
    const f = fixture();
    f.canvas.getContext.mockReturnValueOnce(null);
    expect(f.start()).toBeNull();
    f.gl.getShaderParameter.mockReturnValueOnce(false);
    expect(f.start()).toBeNull();
    expect(f.gl.deleteShader).toHaveBeenCalledOnce();
    f.gl.getProgramParameter.mockReturnValueOnce(false);
    expect(f.start()).toBeNull();
    expect(f.gl.deleteProgram).toHaveBeenCalledOnce();
    expect(f.callbacks.size).toBe(0);
  });

  it('switches to fallback on a preference change after mount', () => {
    const f = fixture();
    f.start();
    f.motion.matches = true;
    f.motion.dispatchEvent(new Event('change'));
    expect(f.onFallback).toHaveBeenCalledOnce();
    expect(f.callbacks.size).toBe(0);
  });
});

describe('renderer resize and hidden-tab work', () => {
  it('does not read layout or reset viewport on unchanged frames', () => {
    const f = fixture();
    const stop = f.start();
    f.tick(0);
    f.tick(34);
    f.tick(68);
    expect(f.canvas.getBoundingClientRect).toHaveBeenCalledOnce();
    expect(f.gl.viewport).toHaveBeenCalledOnce();
    expect(f.gl.drawArrays).toHaveBeenCalledTimes(3);
    stop?.();
  });

  it('updates only on an observed resize or changed DPR, including a zero-sized canvas', () => {
    const f = fixture();
    const stop = f.start();
    f.tick(0);
    f.window.devicePixelRatio = 1.5;
    f.tick(34);
    expect(f.gl.viewport).toHaveBeenLastCalledWith(0, 0, 585, 1266);
    f.canvas.getBoundingClientRect.mockReturnValue({ width: 0, height: 0 });
    f.invalidateSize();
    f.tick(68);
    expect(f.gl.viewport).toHaveBeenLastCalledWith(0, 0, 0, 0);
    expect(f.gl.drawArrays).toHaveBeenCalledTimes(2);
    f.canvas.getBoundingClientRect.mockReturnValue({ width: 820, height: 1180 });
    f.invalidateSize();
    f.tick(102);
    expect(f.gl.viewport).toHaveBeenLastCalledWith(0, 0, 1230, 1770);
    expect(f.gl.drawArrays).toHaveBeenCalledTimes(3);
    stop?.();
  });

  it('defers hidden resize work until visibility resumes and ignores late callbacks after disposal', () => {
    const f = fixture();
    const stop = f.start();
    f.tick(0);
    f.document.hidden = true;
    f.document.dispatchEvent(new Event('visibilitychange'));
    f.canvas.getBoundingClientRect.mockReturnValue({ width: 820, height: 1180 });
    f.invalidateSize();
    f.tick(1000);
    expect(f.canvas.getBoundingClientRect).toHaveBeenCalledOnce();
    expect(f.gl.viewport).toHaveBeenCalledOnce();
    f.document.hidden = false;
    f.document.dispatchEvent(new Event('visibilitychange'));
    f.tick(2000);
    expect(f.gl.viewport).toHaveBeenLastCalledWith(0, 0, 1640, 2360);
    stop?.();
    f.invalidateSize();
    f.tick(2034);
    expect(f.gl.viewport).toHaveBeenCalledTimes(2);
    expect(f.callbacks.size).toBe(0);
  });

  it('does not draw or size a canvas initialized in a hidden document', () => {
    const f = fixture();
    f.document.hidden = true;
    const stop = f.start();
    expect(f.canvas.getBoundingClientRect).not.toHaveBeenCalled();
    expect(f.gl.viewport).not.toHaveBeenCalled();
    expect(f.callbacks.size).toBe(0);
    f.document.hidden = false;
    f.document.dispatchEvent(new Event('visibilitychange'));
    f.tick(1000);
    expect(f.gl.drawArrays).toHaveBeenCalledOnce();
    expect(f.gl.viewport).toHaveBeenLastCalledWith(0, 0, 780, 1688);
    stop?.();
  });
});

describe('actual WebGL drawing-buffer resolution', () => {
  it('uses the allocated buffer for viewport and R when a browser limits the requested size', () => {
    const f = fixture();
    f.setBufferLimit(390, 844);
    const stop = f.start();
    f.tick(0);
    expect(f.canvas.width).toBe(780);
    expect(f.canvas.height).toBe(1688);
    expect(f.gl.viewport).toHaveBeenLastCalledWith(0, 0, 390, 844);
    expect(f.gl.uniform2f).toHaveBeenLastCalledWith('R', 390, 844);
    expect(f.gl.drawArrays).toHaveBeenCalledOnce();
    // The driver may change its allocation without a CSS ResizeObserver event.
    f.setBufferLimit(585, 1266);
    f.tick(34);
    expect(f.gl.viewport).toHaveBeenLastCalledWith(0, 0, 585, 1266);
    expect(f.gl.uniform2f).toHaveBeenLastCalledWith('R', 585, 1266);
    expect(f.canvas.getBoundingClientRect).toHaveBeenCalledOnce();
    stop?.();
  });

  it('never divides the shader coordinates by an empty drawing buffer', () => {
    const f = fixture();
    f.setBufferLimit(0, 0);
    const stop = f.start();
    f.tick(0);
    expect(f.gl.drawArrays).not.toHaveBeenCalled();
    expect(f.gl.uniform2f).not.toHaveBeenCalled();
    f.setBufferLimit(780, 1688);
    f.tick(34);
    expect(f.gl.uniform2f).toHaveBeenLastCalledWith('R', 780, 1688);
    expect(f.gl.drawArrays).toHaveBeenCalledOnce();
    stop?.();
  });

  it('still resizes without ResizeObserver support', () => {
    const f = fixture();
    vi.stubGlobal('ResizeObserver', undefined);
    const stop = f.start();
    f.tick(0);
    f.canvas.getBoundingClientRect.mockReturnValue({ width: 500, height: 600 });
    f.tick(34);
    expect(f.gl.viewport).toHaveBeenLastCalledWith(0, 0, 1000, 1200);
    expect(f.gl.uniform2f).toHaveBeenLastCalledWith('R', 1000, 1200);
    stop?.();
  });
});

describe('real lightning scheduler through the renderer', () => {
  it('draws one decaying pulse per strike from the seeded scheduler', () => {
    const f = fixture();
    f.getState.mockReturnValue({ ...state, weather: { cloud: 1, storm: 1, rain: 1, snow: 0, hail: 0 } });
    const stop = f.start({ lightningSeed: 7 });
    const flashes: number[] = [];
    let bolt: number[] = [];
    for (let time = 0; time <= 5500; time += 34) {
      f.gl.uniform1f.mockClear();
      f.tick(time);
      const value = (name: string) => f.gl.uniform1f.mock.calls.find((call) => call[0] === name)?.[1] as number;
      flashes.push(value('FL'));
      if (value('FL') > 0 && !bolt.length) bolt = [value('BX'), value('BS')];
    }
    const first = flashes.findIndex((value) => value > 0);
    expect(first).toBeGreaterThan(Math.floor(3000 / 34));
    expect(flashes.slice(0, first).every((value) => value === 0)).toBe(true);
    expect(bolt[0]).toBeGreaterThanOrEqual(0.15);
    expect(bolt[0]).toBeLessThanOrEqual(0.85);
    const pulse = flashes.slice(first, first + 40);
    const end = pulse.findIndex((value) => value === 0);
    expect(end).toBeGreaterThan(1);
    for (let i = 1; i < end; i += 1) expect(pulse[i]).toBeLessThanOrEqual(pulse[i - 1] ?? 0);
    stop?.();
  });

  it('repeats the same strike for the same seed', () => {
    const run = () => {
      const f = fixture();
      f.getState.mockReturnValue({ ...state, weather: { cloud: 1, storm: 1, rain: 1, snow: 0, hail: 0 } });
      const stop = f.start({ lightningSeed: 11 });
      for (let time = 0; time <= 4000; time += 34) f.tick(time);
      stop?.();
      return f.gl.uniform1f.mock.calls.filter((call) => call[0] === 'BX' || call[0] === 'BS').map((call) => call[1]);
    };
    expect(run()).toEqual(run());
  });

  it('never strikes in fair weather', () => {
    const f = fixture();
    f.getState.mockReturnValue({ ...state, weather: { cloud: 0.2, storm: 0, rain: 0, snow: 0, hail: 0 } });
    const stop = f.start({ lightningSeed: 7 });
    for (let time = 0; time <= 6000; time += 34) f.tick(time);
    const flashes = f.gl.uniform1f.mock.calls.filter((call) => call[0] === 'FL').map((call) => call[1]);
    expect(flashes.length).toBeGreaterThan(100);
    expect(flashes.every((value) => value === 0)).toBe(true);
    stop?.();
  });
});
