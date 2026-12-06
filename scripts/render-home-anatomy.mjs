/**
 * Re-draws the 37 pictures of the home page's "anatomy lab" section (src/components/home-v3/AnatomyLabTeaser.astro)
 * from the lab's own 3D model, and writes them as individual WebP files in four sizes:
 *
 *   public/images/home/anatomy-spread/wide-3840/00.webp ... 36.webp   3840 x 2131  (wide screens, sharp ones)
 *   public/images/home/anatomy-spread/wide-1920/                      1920 x 1066
 *   public/images/home/anatomy-spread/tall-2160/                      2160 x 2700  (upright phones, sharp ones)
 *   public/images/home/anatomy-spread/tall-1080/                      1080 x 1350
 *
 * The look is the approved rendering of 2026-11-28 (the old sprite sheets): the skeleton from the axial and limbs
 * models, the lab's own scene code (src/islands/anatomyscene.ts) and board layout (anatomyspread.ts), turning a half
 * turn and then another half turn while the bones spread onto a flat board. The settings that reproduce that look are
 * the constants below (camera, turn, spread, light, tone); change one and the pictures change.
 *
 * Needs only what is installed: Playwright's Chromium (headless, software WebGL), sharp, and esbuild (which Vite
 * brings with it) to bundle the lab's scene code for the page the browser draws on. Nothing is added to package.json.
 *
 * Run (about 15 to 30 minutes with software WebGL; add --only wide or --only tall, or --frames 0,12,24,36 to do less):
 *
 *   node scripts/render-home-anatomy.mjs
 *
 * Options: --out <folder>   where the sets go (default public/images/home/anatomy-spread)
 *          --only wide|tall one orientation only
 *          --frames 0,12    only these steps
 *          --png <folder>   also keep each 4K picture as a PNG there (for comparing)
 */
import { createRequire } from 'node:module';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'package.json'));
const sharp = require('sharp');
const { build } = require('esbuild');
const { chromium } = require('@playwright/test');

// ---------------------------------------------------------------------------------------------------------------------
// The approved look. These numbers were fitted to the old sprite sheets (frames 0 to 36, both orientations).
// ---------------------------------------------------------------------------------------------------------------------

const LAST_STEP = 36;
/** Size of each set, and the render it is made from (the biggest of its orientation, drawn once). */
const ORIENTATIONS = {
  wide: {
    sets: [
      { name: 'wide-3840', width: 3840, height: 2131, quality: 80 },
      { name: 'wide-1920', width: 1920, height: 1066, quality: 80 },
    ],
    /** The board's width compared with its height: wide pictures lay the bones out in long rows. */
    boardAspect: 8.4,
  },
  tall: {
    sets: [
      { name: 'tall-2160', width: 2160, height: 2700, quality: 80 },
      { name: 'tall-1080', width: 1080, height: 1350, quality: 80 },
    ],
    boardAspect: 1.6,
  },
};
/**
 * The turn: the camera swings round to the back of the skeleton (a half turn, easing in and out, done by step 18) and
 * comes back to the front at an even pace by step 36, while the bones spread.
 */
const BACK_TURN = [180, 176, 167, 156];
const yawOf = (step) => (step <= 18 ? 90 * (1 - Math.cos((2 * Math.PI * step) / LAST_STEP)) : step <= 21 ? BACK_TURN[step - 18] : (156 * (LAST_STEP - step)) / (LAST_STEP - 21));
/** How far the bones have spread (0 together, 1 on the board): slowly at first, all the way there by step 27. */
const spreadOf = (step) => Math.min(1, (step / 27) ** 1.7);
/** The camera is this share of the lab's fitting distance away (closer than the lab's own margin), and nearly flat: a narrow lens. */
const CAMERA = { bodyFit: 0.925, boardFit: 0.925, fov: 8 };
/** The scene's lights, and the model's colour: neutral grey, as in the approved pictures. */
const LIGHT = { ambient: 0.35, key: 2.3, model: '#e8e8e8' };
/** Tone curve (grey in the render to grey in the picture), fitted so the shading matches the approved pictures. */
const TONE = {
  from: [0, 97, 129, 146, 160, 168, 173, 183, 190, 196, 201, 205, 210, 212, 213, 214, 215, 217, 255],
  to: [0, 98, 104, 108, 126, 140, 149, 162, 170, 177, 183, 189, 196, 204, 208, 211, 214, 218, 255],
};

// ---------------------------------------------------------------------------------------------------------------------
// The page the browser draws on: the lab's own scene, bundled from src/islands/anatomyscene.ts.
// ---------------------------------------------------------------------------------------------------------------------

const ENTRY = `
import { createLabScene } from ${JSON.stringify(join(root, 'src/islands/anatomyscene.ts'))};
const w = window;
w.boot = async (opts) => {
  const canvas = document.getElementById('c');
  const colors = { page: '#fff', surface: '#fff', ink: '#000', inkSoft: '#000', line: '#000', model: opts.model,
    modelAlt: opts.model, modelSelected: opts.model, dimAlpha: 0.2, fadedOpacity: 0.35, font: 'sans-serif', rim: '',
    rimStrength: 0, rimSoft: '', rimSoftStrength: 0, skinOutline: '', skinOutlinePower: 2.6, skinOutlineAlpha: 0.55 };
  w.scene = createLabScene({ canvas, reducedMotion: true, colors, onRender: () => {} });
  const result = await w.scene.load(opts.urls, opts.ids);
  return result && { found: result.found.length, missing: result.missing.length };
};
w.draw = (yawDeg, spread, aspect, bodyFit, boardFit) => {
  const s = w.scene;
  globalThis.__ASPECT = aspect;
  const home = (fraction) => { s.setSpread(0); s.setSpread(fraction); const c = s.cameraState(); return { p: c.position, t: c.target, up: c.up }; };
  const body = home(0);
  const board = home(1);
  const here = home(spread);
  const dist = (h) => Math.hypot(h.p[0] - h.t[0], h.p[1] - h.t[1], h.p[2] - h.t[2]);
  // The camera keeps one distance and one aim through the whole move, as the pictures show: the lab's own fit for the
  // body at the start, drifting to its fit for the board as the bones spread.
  const e = spread;
  const lerp = (a, b) => a.map((v, i) => v + (b[i] - v) * e);
  const target = lerp(body.t, board.t);
  const d = (dist(body) * bodyFit + (dist(board) * boardFit - dist(body) * bodyFit) * e);
  const a = (yawDeg * Math.PI) / 180;
  s.applyCameraState({ position: [target[0] + d * Math.sin(a), target[1], target[2] + d * Math.cos(a)], target, up: here.up });
  return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))));
};
`;

/** anatomyspread.ts with the board's shape (BOARD_ASPECT) and anatomyscene.ts with its lights read from the page. */
function patches() {
  return {
    name: 'render-home-anatomy',
    setup(b) {
      b.onLoad({ filter: /anatomyspread\.ts$/ }, ({ path }) => {
        const source = readFileSync(path, 'utf8');
        const patched = source.replace('Math.sqrt(area * BOARD_ASPECT)', 'Math.sqrt(area * (globalThis.__ASPECT ?? BOARD_ASPECT))');
        if (patched === source) throw new Error('anatomyspread.ts changed: update the patch in scripts/render-home-anatomy.mjs');
        return { contents: patched, loader: 'ts' };
      });
      b.onLoad({ filter: /anatomyscene\.ts$/ }, ({ path }) => {
        const source = readFileSync(path, 'utf8');
        const patched = source
          .replace('new THREE.AmbientLight(undefined, 0.85)', 'new THREE.AmbientLight(undefined, globalThis.__AMBIENT ?? 0.85)')
          .replace('new THREE.DirectionalLight(undefined, 2.3)', 'new THREE.DirectionalLight(undefined, globalThis.__KEY ?? 2.3)')
          .replace('new THREE.PerspectiveCamera(35, 1, 0.1, 1000)', 'new THREE.PerspectiveCamera(globalThis.__FOV ?? 35, 1, 0.1, 1000)');
        if (patched.split('globalThis.__').length !== 4) throw new Error('anatomyscene.ts changed: update the patch in scripts/render-home-anatomy.mjs');
        return { contents: patched, loader: 'ts' };
      });
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Tone curve and drawing
// ---------------------------------------------------------------------------------------------------------------------

function toneTable() {
  const table = new Uint8Array(256);
  const { from, to } = TONE;
  for (let value = 0; value < 256; value += 1) {
    let k = 1;
    while (k < from.length - 1 && value > from[k]) k += 1;
    const span = from[k] - from[k - 1] || 1;
    const t = Math.min(1, Math.max(0, (value - from[k - 1]) / span));
    table[value] = Math.round(to[k - 1] + (to[k] - to[k - 1]) * t);
  }
  return table;
}

async function tone(png, table) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) {
    // Straight (not premultiplied) grey: the three channels are equal, so one lookup serves all.
    const v = table[data[i]];
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } });
}

function contentType(file) {
  if (file.endsWith('.html')) return 'text/html';
  if (file.endsWith('.js')) return 'text/javascript';
  return 'application/octet-stream';
}

async function main() {
  const { values } = parseArgs({ options: { out: { type: 'string' }, only: { type: 'string' }, frames: { type: 'string' }, png: { type: 'string' } } });
  const out = resolve(values.out ?? join(root, 'public/images/home/anatomy-spread'));
  const steps = values.frames ? values.frames.split(',').map(Number) : Array.from({ length: LAST_STEP + 1 }, (_, i) => i);
  const kinds = values.only ? [values.only] : Object.keys(ORIENTATIONS);
  for (const kind of kinds) if (!ORIENTATIONS[kind]) throw new Error(`--only must be wide or tall, not ${kind}`);

  const scratch = mkdtempSync(join(tmpdir(), 'render-home-anatomy-'));
  const entry = join(scratch, 'entry.ts');
  writeFileSync(entry, ENTRY);
  writeFileSync(join(scratch, 'index.html'), '<!doctype html><html><body><style>html,body{margin:0;background:transparent}canvas{display:block;width:100vw;height:100vh}</style><canvas id="c"></canvas><script src="bundle.js"></script></body></html>');
  await build({ entryPoints: [entry], bundle: true, outfile: join(scratch, 'bundle.js'), format: 'iife', resolveExtensions: ['.ts', '.js', '.mjs', '.json'], logLevel: 'warning', plugins: [patches()] });

  const roots = [scratch, join(root, 'public')];
  const server = createServer((request, response) => {
    const path = decodeURIComponent((request.url ?? '/').split('?')[0]);
    for (const dir of roots) {
      // Only files inside the two folders are served: a request path with ".." cannot climb out of them.
      const file = resolve(dir, `.${sep}${path === '/' ? 'index.html' : path}`);
      if (!file.startsWith(resolve(dir) + sep)) continue;
      if (existsSync(file) && statSync(file).isFile()) {
        response.writeHead(200, { 'content-type': contentType(file) });
        createReadStream(file).pipe(response);
        return;
      }
    }
    response.writeHead(404).end();
  }).listen(0);
  const port = server.address().port;

  const ids = [];
  for (const part of ['axial', 'limbs']) {
    const source = JSON.parse(readFileSync(join(root, `content/visuals/anatomy-skeleton-${part}.json`), 'utf8'));
    for (const label of source.labels) ids.push(label.id);
  }
  const table = toneTable();
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    for (const kind of kinds) {
      const { sets, boardAspect } = ORIENTATIONS[kind];
      const [biggest] = sets;
      // The scene draws at a pixel ratio of 2 at most: the page is half the size, the picture comes out whole.
      const context = await browser.newContext({ viewport: { width: Math.ceil(biggest.width / 2), height: Math.ceil(biggest.height / 2) }, deviceScaleFactor: 2 });
      const page = await context.newPage();
      await page.addInitScript(`globalThis.__AMBIENT = ${LIGHT.ambient}; globalThis.__KEY = ${LIGHT.key}; globalThis.__FOV = ${CAMERA.fov};`);
      await page.goto(`http://localhost:${port}/`);
      const loaded = await page.evaluate((o) => window.boot(o), { urls: ['/models/anatomy/skeleton-axial.glb', '/models/anatomy/skeleton-limbs.glb'], ids, model: LIGHT.model });
      if (!loaded || loaded.missing > 0) throw new Error(`The skeleton models did not load: ${JSON.stringify(loaded)}`);
      for (const set of sets) mkdirSync(join(out, set.name), { recursive: true });
      if (values.png) mkdirSync(resolve(values.png), { recursive: true });
      for (const step of steps) {
        await page.evaluate(([yaw, spread, aspect, bodyFit, boardFit]) => window.draw(yaw, spread, aspect, bodyFit, boardFit), [yawOf(step), spreadOf(step), boardAspect, CAMERA.bodyFit, CAMERA.boardFit]);
        const shot = await page.screenshot({ omitBackground: true });
        const name = String(step).padStart(2, '0');
        const toned = await tone(shot, table);
        const big = await toned.resize(biggest.width, biggest.height, { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer();
        if (values.png) await sharp(big).toFile(join(resolve(values.png), `${kind}-${name}.png`));
        for (const set of sets) {
          const picture = set === biggest ? sharp(big) : sharp(big).resize(set.width, set.height, { fit: 'fill', kernel: 'lanczos3' });
          const info = await picture.webp({ quality: set.quality, alphaQuality: 100, effort: 6, smartSubsample: false }).toFile(join(out, set.name, `${name}.webp`));
          console.log(`${set.name}/${name}.webp ${info.width}x${info.height} ${info.size} bytes`);
        }
      }
      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
