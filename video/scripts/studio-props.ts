/** Writes .work/studio-props.json (the fake sample scene with estimated timing) for `npm run studio`. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sampleProps } from '../src/lib/studio-props.ts';

const here = dirname(fileURLToPath(import.meta.url));
const scene = JSON.parse(readFileSync(join(here, '..', 'fixtures', 'sample-board.scene.json'), 'utf8'));
const css = readFileSync(join(resolve(here, '..', '..'), 'src', 'styles', 'tokens.css'), 'utf8');
mkdirSync(join(here, '..', '.work'), { recursive: true });
writeFileSync(join(here, '..', '.work', 'studio-props.json'), JSON.stringify(sampleProps(scene, css)));
