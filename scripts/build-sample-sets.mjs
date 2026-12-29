#!/usr/bin/env node
/**
 * Writes the sample study sets in content/samples/study-sets from the samples they come from. Run it after changing one
 * of those samples; never edit the sets by hand.
 *
 *   node scripts/build-sample-sets.mjs
 */
import './content/hooks.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoContent } from './content/files.mjs';

const { SAMPLE_SETS, sampleSetFiles } = await import('./content/sample-sets.ts');
const folder = join(repoContent, SAMPLE_SETS);
const files = sampleSetFiles(repoContent);
mkdirSync(folder, { recursive: true });
for (const [name, text] of files) writeFileSync(join(folder, name), text);
console.log(`wrote ${files.size} sample study sets in content/${SAMPLE_SETS}`);
