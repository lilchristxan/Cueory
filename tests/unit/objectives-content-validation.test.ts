import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { validateTargets } from '../../scripts/check-content/validate';

let dir: string;
let file: string;
const bundle = () => ({
  status: 'sample',
  module: 'sample-module',
  objectives: [{ id: 'sample-objective', module: 'sample-module', bloom: 'apply', wording: 'Apply a sample rule.' }],
  scriptSections: [{ id: 'sample-section', objectiveIds: ['sample-objective'] }],
  questions: [{ id: 'sample-question', objectiveId: 'sample-objective' }],
});

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cueory-objectives-'));
  file = join(dir, 'objectives.sample.json');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

async function validate(data: unknown) {
  writeFileSync(file, JSON.stringify(data));
  return validateTargets([file], { mapFile: join(dir, 'unused.json') });
}

describe('objectives bundles in content validation', () => {
  it('recognizes a covered bundle with question references', async () => {
    expect((await validate(bundle())).problems).toEqual([]);
  });

  it('validates standalone objective definitions without requiring artifacts', async () => {
    const { status, module, objectives } = bundle();
    expect((await validate({ status, module, objectives })).problems).toEqual([]);
  });

  it('rejects unknown references and missing coverage', async () => {
    const data = bundle();
    data.questions[0].objectiveId = 'unknown';
    const { problems } = await validate(data);
    expect(problems.join('\n')).toContain('unknown objective');
    expect(problems.join('\n')).toContain('lacks testing coverage');
  });

  it('rejects invalid document fields and unexpected fields', async () => {
    const { problems } = await validate({ ...bundle(), status: 'invalid', unexpected: true });
    expect(problems.join('\n')).toContain('status');
    expect(problems.join('\n')).toContain('unexpected fields: unexpected');
  });
});
