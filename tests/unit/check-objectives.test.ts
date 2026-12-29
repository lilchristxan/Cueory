import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BLOOM_LEVELS,
  checkObjectivesBundleFile,
  checkObjectivesCoverage,
  checkObjectivesSeparateFiles,
  extractObjectiveIds,
  validateObjectives,
} from '../../scripts/check-objectives.mjs';
import { objectivesProblems } from '../../src/content/objectives-schema';

interface SampleArtifact {
  id: string;
  objectiveId?: string;
  objectiveIds?: string[];
  lo?: string;
}

function makeValidBundle(): {
  module: string;
  objectives: Array<{ id: string; module: string; bloom: string; wording: string }>;
  scriptSections: SampleArtifact[];
  studyItems: SampleArtifact[];
  caseSteps: SampleArtifact[];
  questions: SampleArtifact[];
} {
  return {
    module: 'sample-module',
    objectives: [
      { id: 'obj-1', module: 'sample-module', bloom: 'remember', wording: 'Recall sample item 1.' },
      { id: 'obj-2', module: 'sample-module', bloom: 'analyze', wording: 'Analyze sample item 2.' },
    ],
    scriptSections: [
      { id: 'sec-1', objectiveIds: ['obj-1'] },
      { id: 'sec-2', objectiveIds: ['obj-2'] },
    ],
    studyItems: [
      { id: 'study-1', objectiveId: 'obj-1' },
      { id: 'study-2', lo: 'obj-2' },
    ],
    caseSteps: [
      { id: 'step-1', objectiveIds: ['obj-1'] },
      { id: 'step-2', objectiveIds: ['obj-2'] },
    ],
    questions: [
      { id: 'q-1', objectiveId: 'obj-1' },
      { id: 'q-2', objectiveId: 'obj-2' },
    ],
  };
}

describe('objectives schema', () => {
  it('accepts a valid objectives document', () => {
    expect(
      objectivesProblems({
        status: 'sample',
        module: 'sample-module',
        objectives: [
          { id: 'sample-obj-1', module: 'sample-module', bloom: 'understand', wording: 'Explain sample concept.' },
        ],
      }),
    ).toEqual([]);
  });

  it('rejects invalid bloom level and empty wording', () => {
    const problems = objectivesProblems({
      status: 'sample',
      module: 'sample-module',
      objectives: [
        { id: 'obj-1', module: 'sample-module', bloom: 'create', wording: 'Bad bloom.' },
        { id: 'obj-2', module: 'sample-module', bloom: 'apply', wording: '' },
      ],
    });
    expect(problems).toHaveLength(2);
    expect(problems.some((p) => p.includes('bloom'))).toBe(true);
    expect(problems.some((p) => p.includes('wording'))).toBe(true);
  });

  it('rejects duplicate ids and module mismatch', () => {
    const problems = objectivesProblems({
      status: 'sample',
      module: 'sample-module',
      objectives: [
        { id: 'obj-1', module: 'sample-module', bloom: 'remember', wording: 'First.' },
        { id: 'obj-1', module: 'other-module', bloom: 'apply', wording: 'Second.' },
      ],
    });
    expect(problems).toHaveLength(2);
    expect(problems.some((p) => p.includes('duplicate objective id'))).toBe(true);
    expect(problems.some((p) => p.includes('other-module'))).toBe(true);
  });
});

describe('check-objectives coverage checker', () => {
  it('exposes the five Cueory Bloom levels', () => {
    expect(BLOOM_LEVELS).toEqual(['remember', 'understand', 'apply', 'analyze', 'evaluate']);
  });

  it('passes when all artifacts reference valid objectives and every objective has teaching and testing coverage', () => {
    const result = checkObjectivesCoverage(makeValidBundle());
    expect(result.ok).toBe(true);
    expect(result.problems).toEqual([]);
    expect(result.coverage['obj-1']).toEqual({
      scriptSections: 1,
      studyItems: 1,
      caseSteps: 1,
      questions: 1,
      teaching: 2,
      testing: 2,
    });
  });

  it('validates the committed sample fixture', () => {
    const samplePath = resolve(process.cwd(), 'content/samples/objectives.sample.json');
    const result = checkObjectivesBundleFile(samplePath);
    expect(result.ok).toBe(true);
    expect(result.problems).toEqual([]);
    const raw = JSON.parse(readFileSync(samplePath, 'utf8'));
    expect(
      objectivesProblems({
        status: raw.status,
        module: raw.module,
        objectives: raw.objectives,
      }),
    ).toEqual([]);
  });

  it('fails if objectives list is empty', () => {
    const result = checkObjectivesCoverage({ objectives: [] });
    expect(result.ok).toBe(false);
    expect(result.problems).toContain('objectives must be a non-empty array');
  });

  it('validates objective fields and duplicate ids', () => {
    const { problems } = validateObjectives([
      { id: 'bad id', module: '', bloom: 'unknown', wording: '' },
      { id: 'dup-1', module: 'm1', bloom: 'remember', wording: 'First' },
      { id: 'dup-1', module: 'm1', bloom: 'apply', wording: 'Second' },
    ]);
    expect(problems.some((p) => p.includes('invalid id'))).toBe(true);
    expect(problems.some((p) => p.includes('missing module'))).toBe(true);
    expect(problems.some((p) => p.includes('invalid bloom'))).toBe(true);
    expect(problems.some((p) => p.includes('missing wording'))).toBe(true);
    expect(problems.some((p) => p.includes('duplicate objective id "dup-1"'))).toBe(true);
  });

  it.each([
    ['scriptSections', 'script section'],
    ['studyItems', 'study item'],
    ['caseSteps', 'case step'],
    ['questions', 'question'],
  ] as const)('fails if any %s entry lacks an objective', (key, label) => {
    const bundle = makeValidBundle();
    bundle[key].push({ id: 'missing-obj-item' });
    const result = checkObjectivesCoverage(bundle);
    expect(result.ok).toBe(false);
    expect(result.problems).toContain(`${label} "missing-obj-item" lacks an objective`);
  });

  it('fails if any artifact references an unknown objective', () => {
    const bundle = makeValidBundle();
    bundle.questions.push({ id: 'q-unknown', objectiveId: 'obj-999' });
    const result = checkObjectivesCoverage(bundle);
    expect(result.ok).toBe(false);
    expect(result.problems).toContain('question "q-unknown" references unknown objective "obj-999"');
  });

  it('fails if an objective lacks teaching coverage', () => {
    const bundle = makeValidBundle();
    bundle.scriptSections = bundle.scriptSections.filter((s) => !s.objectiveIds?.includes('obj-2'));
    bundle.studyItems = bundle.studyItems.filter((s) => s.lo !== 'obj-2');
    const result = checkObjectivesCoverage(bundle);
    expect(result.ok).toBe(false);
    expect(result.problems).toContain(
      'objective "obj-2" lacks teaching coverage (needs at least one script section or study item)',
    );
  });

  it('fails if an objective lacks testing coverage', () => {
    const bundle = makeValidBundle();
    bundle.caseSteps = bundle.caseSteps.filter((s) => !s.objectiveIds?.includes('obj-1'));
    bundle.questions = bundle.questions.filter((q) => q.objectiveId !== 'obj-1');
    const result = checkObjectivesCoverage(bundle);
    expect(result.ok).toBe(false);
    expect(result.problems).toContain(
      'objective "obj-1" lacks testing coverage (needs at least one case step or question)',
    );
  });

  it('extracts and deduplicates objective ids cleanly', () => {
    expect(extractObjectiveIds({ objectiveId: 'a', objectiveIds: ['a', 'b'] })).toEqual({
      ids: ['a', 'b'],
      problems: [],
    });
    expect(extractObjectiveIds({ objectiveIds: [''] }).problems).toContain('contains an empty objective reference');
  });

  it('supports separate JSON files via checkObjectivesSeparateFiles and CLI', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cueory-objectives-'));
    try {
      const objFile = join(dir, 'objectives.json');
      const scriptFile = join(dir, 'script.json');
      const studyFile = join(dir, 'study.json');
      const caseFile = join(dir, 'case.json');
      const qFile = join(dir, 'questions.json');
      const bundle = makeValidBundle();

      writeFileSync(objFile, JSON.stringify({ module: bundle.module, objectives: bundle.objectives }));
      writeFileSync(scriptFile, JSON.stringify({ sections: bundle.scriptSections }));
      writeFileSync(studyFile, JSON.stringify({ items: bundle.studyItems }));
      writeFileSync(caseFile, JSON.stringify({ steps: bundle.caseSteps }));
      writeFileSync(qFile, JSON.stringify({ questions: bundle.questions }));

      const separateResult = checkObjectivesSeparateFiles({
        objectivesPath: objFile,
        scriptPath: scriptFile,
        studyPath: studyFile,
        casePath: caseFile,
        questionsPath: qFile,
      });
      expect(separateResult.ok).toBe(true);

      const cliOut = execFileSync('node', ['scripts/check-objectives.mjs'], {
        cwd: process.cwd(),
        encoding: 'utf8',
      });
      expect(cliOut).toContain('Objectives valid:');

      const badBundle = join(dir, 'bad.json');
      writeFileSync(
        badBundle,
        JSON.stringify({
          objectives: [{ id: 'obj-only', module: 'm', bloom: 'remember', wording: 'Only one.' }],
          scriptSections: [{ id: 's1', objectiveId: 'obj-only' }],
        }),
      );

      let exitStatus = 0;
      let stderr = '';
      try {
        execFileSync('node', ['scripts/check-objectives.mjs', badBundle], {
          cwd: process.cwd(),
          encoding: 'utf8',
        });
      } catch (err: unknown) {
        const execErr = err as { status?: number; stderr?: string };
        exitStatus = execErr.status ?? 0;
        stderr = execErr.stderr ?? '';
      }
      expect(exitStatus).toBe(1);
      expect(stderr).toContain('lacks testing coverage');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
