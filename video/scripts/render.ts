/**
 * Render a board scene to MP4 on this machine. Nothing is fetched at render time: colours come from
 * src/styles/tokens.css, the font from public/fonts, the browser from --browser.
 *
 * usage: node scripts/render.ts SCENE.json CLIPS_DIR OUT.mp4 --browser PATH [--size 1920x1080] [--concurrency 2]
 *        [--outro FILE.mp4] [--silent] [--still S1,S2 --png FILE_OR_PREFIX] [--clip START:END]
 * CLIPS_DIR is the folder plan.ts wrote (timeline.json, captions.vtt, narration.wav). The caption file is copied
 * beside the MP4 with the same name and .vtt.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundle } from '@remotion/bundler';
import { renderMedia, renderStill, selectComposition } from '@remotion/renderer';
import { parseScene } from '../src/lib/scene.ts';
import { boardColours, boardType } from '../src/lib/tokens.ts';
import { muxArgs, outroArgs } from '../src/lib/ffmpeg.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const argv = process.argv.slice(2);
const flag = (name: string) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined; };
const [scenePath, dir, out] = argv.filter((a, i) => !a.startsWith('--') && !argv[i - 1]?.startsWith('--'));
if (!scenePath || !dir || !out) throw new Error('usage: render.ts SCENE.json CLIPS_DIR OUT.mp4 --browser PATH');
const browser = flag('browser') ?? process.env.CUEORY_VIDEO_BROWSER;
if (!browser || !existsSync(browser)) throw new Error('give --browser with the path of an installed Chromium; nothing is downloaded');
const [width, height] = (flag('size') ?? '1920x1080').split('x').map(Number);
const concurrency = Math.min(2, Number(flag('concurrency') ?? 2));
const fps = 30;

const scene = parseScene(JSON.parse(readFileSync(scenePath, 'utf8')));
const timeline = JSON.parse(readFileSync(join(dir, 'timeline.json'), 'utf8'));
const css = readFileSync(join(repo, 'src/styles/tokens.css'), 'utf8');
const inputProps = { scene, timeline, colours: boardColours(css), type: boardType(css), width, height };

// The only static file is the site's own Lato, copied from public/fonts into a folder next to the clips.
const staged = join(dir, 'public');
mkdirSync(staged, { recursive: true });
copyFileSync(join(repo, 'public/fonts/lato-latin-400-normal.woff2'), join(staged, 'lato-latin-400-normal.woff2'));

const serveUrl = await bundle({ entryPoint: join(here, '..', 'src', 'index.ts'), publicDir: staged });
const composition = await selectComposition({ serveUrl, id: 'Board', inputProps, browserExecutable: browser });

const still = flag('still');
if (still !== undefined) {
  // --still takes one or more times in seconds, separated by commas; --png is a file name, or a prefix when there are several.
  const times = still.split(',').map(Number);
  for (const sec of times) {
    const output = times.length === 1 ? flag('png')! : `${flag('png')}-${String(Math.round(sec * 10)).padStart(5, '0')}.png`;
    await renderStill({ composition, serveUrl, inputProps, browserExecutable: browser, output, frame: Math.round(sec * fps) });
  }
  console.log('stills written');
  process.exit(0);
}

const clip = flag('clip')?.split(':').map(Number);
const silent = `${out}.silent.mp4`;
await renderMedia({
  composition, serveUrl, inputProps, browserExecutable: browser, codec: 'h264', crf: 16, concurrency,
  outputLocation: silent, ...(clip ? { frameRange: [Math.round(clip[0] * fps), Math.round(clip[1] * fps) - 1] as [number, number] } : {}),
  onProgress: ({ progress }) => { if (Math.round(progress * 100) % 10 === 0) process.stdout.write(`\r${Math.round(progress * 100)}%`); },
});
console.log('');

let current = silent;
if (!argv.includes('--silent') && !clip) {
  const voiced = `${out}.voiced.mp4`;
  execFileSync('ffmpeg', muxArgs(silent, join(dir, 'narration.wav'), voiced));
  current = voiced;
  const outro = flag('outro');
  if (outro) {
    const joined = `${out}.joined.mp4`;
    execFileSync('ffmpeg', outroArgs(voiced, outro, { width, height, fps }, joined));
    current = joined;
  }
}
renameSync(current, out);
if (!clip) copyFileSync(join(dir, 'captions.vtt'), out.replace(/\.mp4$/, '.vtt'));
console.log('wrote', out);
