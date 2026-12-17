import { expect, test } from '@playwright/test';
import { atmosphereGLSL } from '../../src/scripts/sky/glsl/atmosphere';

// RGB values independently calculated from #1545's atmosphere equations and
// final 1-exp(-col*1.25) tone mapping, before its final subpixel dither.
const samples = [
  { a: 25, x: .5, y: 0, sx: .5, rgb: [135, 158, 177] },
  { a: 25, x: .5, y: 1, sx: .5, rgb: [36, 88, 159] },
  { a: -25, x: .5, y: 0, sx: .5, rgb: [4, 5, 10] },
  { a: -25, x: .5, y: 1, sx: .5, rgb: [1, 2, 5] },
  { a: -1.5, x: .1, y: .03, sx: .1, rgb: [198, 137, 122] },
  { a: -3, x: .95, y: .16, sx: .05, rgb: [98, 79, 102] },
  { a: -3, x: .95, y: .02, sx: .05, rgb: [70, 66, 92] },
  { a: -12, x: .4, y: .5, sx: .2, rgb: [14, 17, 34] },
  { a: -3, x: .05, y: .16, sx: .05, rgb: [153, 123, 117] },
];

test('w4 atmosphere compiles in WebGL and matches reference sky pixels', async ({ page }) => {
  const actual = await page.evaluate(({ chunk, samples }) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const gl = canvas.getContext('webgl', { antialias: false, premultipliedAlpha: false });
    if (!gl) throw new Error('WebGL unavailable for atmosphere shader test');
    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('createShader failed');
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'compile failed');
      return shader;
    };
    const program = gl.createProgram();
    if (!program) throw new Error('createProgram failed');
    gl.attachShader(program, compile(gl.VERTEX_SHADER, 'attribute vec2 p; void main(){gl_Position=vec4(p,0.,1.);}'));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, `
      precision highp float;
      uniform float SA, SX;
      uniform vec2 sampleUV;
      void main() {
        vec2 uv = sampleUV;
        float a = SA;
        ${chunk}
        gl_FragColor = vec4(1. - exp(-col * 1.25), 1.);
      }
    `));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'link failed');
    gl.useProgram(program);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const p = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    gl.viewport(0, 0, 1, 1);
    gl.disable(gl.DITHER);
    const pixel = new Uint8Array(4);
    const results = samples.map(({ a, x, y, sx }) => {
      gl.uniform1f(gl.getUniformLocation(program, 'SA'), a);
      gl.uniform1f(gl.getUniformLocation(program, 'SX'), sx);
      gl.uniform2f(gl.getUniformLocation(program, 'sampleUV'), x, y);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return Array.from(pixel);
    });
    if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL error rendering atmosphere');
    return results;
  }, { chunk: atmosphereGLSL, samples });

  for (const [i, sample] of samples.entries()) {
    expect(actual[i][3]).toBe(255);
    for (const [channel, expected] of sample.rgb.entries()) {
      // A one-byte rounding difference across GPUs is allowed.
      expect(Math.abs(actual[i][channel] - expected), `sample ${i}, channel ${channel}`).toBeLessThanOrEqual(1);
    }
  }
});
