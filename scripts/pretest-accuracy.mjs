// Prints the pre-test accuracy scorecard and writes docs/learning/pretest-accuracy.md (and the baseline with --baseline).
// The logic is TypeScript (src/islands/adaptive-learning/pretest-accuracy.ts); this wrapper bundles it with the esbuild that
// the project already has, so no new dependency is needed. Synthetic data only.
import { mkdirSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

const result = await build({
  entryPoints: ['src/islands/adaptive-learning/pretest-accuracy.ts'],
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const code = result.outputFiles[0].text;
const mod = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

const card = mod.buildScorecard();
console.log(mod.consoleTable(card));
const date = new Date().toISOString().slice(0, 10);
mkdirSync('docs/learning', { recursive: true });
writeFileSync('docs/learning/pretest-accuracy.md', mod.renderDocument(card, date));
console.log('\nWrote docs/learning/pretest-accuracy.md');
if (process.argv.includes('--baseline')) {
  mkdirSync('tests/unit/fixtures', { recursive: true });
  writeFileSync('tests/unit/fixtures/pretest-accuracy-baseline.json', JSON.stringify(mod.baselineFrom(card), null, 2) + '\n');
  console.log('Wrote tests/unit/fixtures/pretest-accuracy-baseline.json (a deliberate, reviewed edit).');
}
