import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Video scene files (Med Math Builder r11). One file per scene, written by the video script and read by the renderer
 * in video/ and by the exporters. Two kinds:
 *   illustrated: one image, labelled regions (the Label it box shape, percent of the picture), and narration lines
 *     with start and end times; every region is written by a line.
 *   worked: a worked problem as narration lines plus an ordered list of board steps, each tied to a line.
 * Objective ids are copied from the module's objectives; this checker only requires that they are present.
 * Real scene files live in the private content store. This repository holds labelled samples only.
 */

const ID = /^[a-z0-9][a-z0-9-]*$/;
const INKS = ['white', 'unknown', 'units'];
const isText = v => typeof v === 'string' && v.trim() !== '';
const isRecord = v => typeof v === 'object' && v !== null && !Array.isArray(v);
const pct = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100;

/**
 * Every problem with one scene file, in plain words. An empty list means the file can be used.
 * @param {unknown} raw
 * @returns {string[]}
 */
export function sceneProblems(raw) {
  if (!isRecord(raw)) return ['a scene must be an object'];
  const problems = [];
  const where = isText(raw.id) ? `scene "${raw.id}"` : 'the scene';
  if (!isText(raw.id) || !ID.test(raw.id)) problems.push(`${where} needs a lowercase id`);
  if (!['sample', 'draft', 'approved'].includes(raw.status)) problems.push(`${where} needs a status of sample, draft or approved`);
  if (!['illustrated', 'worked'].includes(raw.kind)) problems.push(`${where} needs a kind of illustrated or worked`);
  const objectives = Array.isArray(raw.objectives) ? raw.objectives : [];
  if (objectives.length === 0 || !objectives.every(isText)) problems.push(`${where} needs at least one objective id`);

  const lines = Array.isArray(raw.lines) ? raw.lines : [];
  if (lines.length === 0) problems.push(`${where} needs narration lines`);
  const lineIds = new Set();
  /** Only the lines that passed the shape check, in order, so a later lookup never meets a null entry. */
  const goodLines = [];
  let previousEnd = 0;
  for (const line of lines) {
    if (!isRecord(line) || !isText(line.id) || !isText(line.text)) { problems.push(`${where}: every line needs an id and its words`); continue; }
    if (lineIds.has(line.id)) problems.push(`${where}: line "${line.id}" appears twice`);
    lineIds.add(line.id);
    goodLines.push(line);
    const timed = Number.isFinite(line.start) && Number.isFinite(line.end) && line.start >= 0 && line.end > line.start;
    if (!timed) problems.push(`${where}: line "${line.id}" needs a start and an end in seconds, end after start`);
    else {
      if (line.start < previousEnd) problems.push(`${where}: line "${line.id}" starts before the previous line ends`);
      previousEnd = line.end;
    }
  }

  if (raw.kind === 'illustrated') {
    const image = raw.image;
    if (!isRecord(image) || !isText(image.id) || !isText(image.alt)) problems.push(`${where} needs an image with an id and alt text`);
    const regions = Array.isArray(raw.regions) ? raw.regions : [];
    if (regions.length === 0) problems.push(`${where} needs labelled regions`);
    const regionIds = new Set();
    for (const region of regions) {
      if (!isRecord(region) || !isText(region.id) || !isText(region.text)) { problems.push(`${where}: a region needs an id and its word`); continue; }
      if (regionIds.has(region.id)) problems.push(`${where}: region "${region.id}" appears twice`);
      regionIds.add(region.id);
      const sized = region.w > 0 && region.h > 0;
      if (![region.x, region.y, region.w, region.h].every(pct) || !sized || region.x + region.w > 100 || region.y + region.h > 100) {
        problems.push(`${where}: region "${region.id}" must be a real box inside the picture (percent values, width and height above 0)`);
      }
    }
    const written = new Set();
    for (const line of lines) {
      if (!isRecord(line) || line.region === undefined) continue;
      if (!regionIds.has(line.region)) problems.push(`${where}: line "${line.id}" writes a region that is not on the picture`);
      else written.add(line.region);
    }
    for (const id of regionIds) if (!written.has(id)) problems.push(`${where}: region "${id}" is never written by a line`);
    if (raw.steps !== undefined) problems.push(`${where}: an illustrated scene has regions, not steps`);
  }

  if (raw.kind === 'worked') {
    const steps = Array.isArray(raw.steps) ? raw.steps : [];
    if (steps.length === 0) problems.push(`${where} needs an ordered list of steps`);
    const stepIds = new Set();
    let lastLine = -1;
    for (const step of steps) {
      if (!isRecord(step) || !isText(step.id) || !isText(step.text)) { problems.push(`${where}: every step needs an id and what is written`); continue; }
      if (stepIds.has(step.id)) problems.push(`${where}: step "${step.id}" appears twice`);
      stepIds.add(step.id);
      if (step.ink !== undefined && !INKS.includes(step.ink)) problems.push(`${where}: step "${step.id}" ink must be white, unknown or units`);
      if (!lineIds.has(step.line)) problems.push(`${where}: step "${step.id}" is tied to a line that does not exist`);
      else {
        const index = goodLines.findIndex(line => line.id === step.line);
        if (index < lastLine) problems.push(`${where}: step "${step.id}" is out of order against the narration`);
        lastLine = index;
      }
    }
    if (raw.regions !== undefined || raw.image !== undefined) problems.push(`${where}: a worked scene has steps, not an image`);
  }
  return problems;
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Every video-scene sample file under tests/fixtures/video-scene. */
export function sceneFiles(base = root) {
  const dir = join(base, 'tests', 'fixtures', 'video-scene');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(name => /^video-scene\..+\.sample\.json$/.test(name)).map(name => join(dir, name));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = process.argv.length > 2 ? process.argv.slice(2) : sceneFiles();
  let bad = 0;
  for (const file of files) {
    const problems = sceneProblems(JSON.parse(readFileSync(file, 'utf8')));
    for (const p of problems) console.error(`${file}: ${p}`);
    bad += problems.length;
  }
  console.log(`${files.length} scene file(s) checked, ${bad} problem(s)`);
  process.exit(bad === 0 ? 0 : 1);
}
