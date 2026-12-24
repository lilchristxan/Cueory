/**
 * The sample study sets in content/samples/study-sets, made from the samples the site already has
 * (docs/proposals/one-study-app.md, plan P8). Only sources that are samples become sets. The files are written by
 * scripts/build-sample-sets.mjs, and tests/unit/sample-sets.test.ts checks that they still match their sources.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { PracticeSamples } from '../../src/lib/math-board/problems';
import type { CaseSamples } from '../../src/lib/medkit/types';
import { casesToSet } from '../../src/study-set/adapters/cases';
import { fillInFileToSet, type FillInFile } from '../../src/study-set/adapters/fill-in';
import { cardFileToSet, type CardFile } from '../../src/study-set/adapters/flashcards';
import { practiceToSet } from '../../src/study-set/adapters/math';
import { organizerFileToSet, type OrganizerFile } from '../../src/study-set/adapters/organizer';
import { questionFileToSet, type QuestionFile } from '../../src/study-set/adapters/questions';
import { serialize } from '../../src/study-set/json';
import type { StudySet } from '../../src/study-set/types';

/** Inside the content folder. */
export const SAMPLE_SETS = 'samples/study-sets';
/** One fixed time for every set, so the same sources always give the same bytes. */
const NOW = '2026-12-24T00:00:00Z';

function fillInSet(file: FillInFile): StudySet {
  const { set, leftOut } = fillInFileToSet(file, NOW);
  if (leftOut.length > 0) throw new Error(`content/fill-in/${file.id}.json: a study set cannot hold ${leftOut.join(', ')}.`);
  return set;
}

/** Every sample set as file text, keyed by its file name, which is the set's own id. */
export function sampleSetFiles(contentDir: string): Map<string, string> {
  const read = <T>(path: string): T => JSON.parse(readFileSync(join(contentDir, path), 'utf8')) as T;
  // A lesson file's id is its name, as in src/content.config.ts.
  const lessonFiles = <T>(folder: string): T[] => readdirSync(join(contentDir, folder)).filter((name) => name.endsWith('.json')).sort()
    .map((name) => ({ ...read<T>(`${folder}/${name}`), id: basename(name, '.json') }));
  const sets = [
    ...lessonFiles<CardFile>('cards').map((file) => cardFileToSet(file, NOW)),
    ...lessonFiles<FillInFile>('fill-in').map(fillInSet),
    ...lessonFiles<OrganizerFile>('organizer').map((file) => organizerFileToSet(file, NOW)),
    ...lessonFiles<QuestionFile>('questions').map((file) => questionFileToSet(file, NOW)),
    practiceToSet(read<PracticeSamples>('samples/math-practice.json'), NOW),
    casesToSet(read<CaseSamples>('samples/math-cases.json'), NOW),
  ];
  return new Map(sets.filter((set) => set.sample).map((set) => [`${set.id}.json`, serialize(set)]));
}
