/**
 * Math practice problems to and from a study set (docs/proposals/one-study-app.md, plan P4f, sections 3.3 and 3.8).
 *
 * Every answer goes in the item's `solution`, and only a sample has one. An item that is not a sample is written without
 * a solution and without the worked lines that would give the answer away, and it never turns back into a problem that
 * can be checked in the browser.
 */
import { SYRINGE_MAX } from '../../lib/math-board/syringe';
import type { ActivityId, PracticeSamples, Problem, Scratch } from '../../lib/math-board/problems';
import type { ItemBase, MathItem, StudyItem, StudySet } from '../types';

type Obj = Record<string, unknown>;

export interface NewSet {
  /** The set's own id, kept forever. */
  id: string;
  title: string;
  /** ISO 8601 UTC time. */
  now: string;
  /** True only for labeled public samples. */
  sample: boolean;
}

const record = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): boolean => typeof value === 'string';
const isNumber = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value);
const isTexts = (value: unknown): boolean => Array.isArray(value) && value.every(isText);
/** The number of one of the choices in `field`. */
const isPlaceIn = (field: string) => (value: unknown, item: Obj): boolean =>
  Number.isInteger(value) && Array.isArray(item[field]) && (value as number) >= 0 && (value as number) < item[field].length;
const isTile = (value: unknown, item: Obj): boolean =>
  isText(value) && Array.isArray(item.tray) && item.tray.some((tile) => record(tile) && tile.id === value);
const isOneOf = (field: string) => (value: unknown, item: Obj): boolean => isText(value) && Array.isArray(item[field]) && item[field].includes(value);
/** The plunger stops only on whole hundredths of a mL. */
const isReading = (value: unknown): boolean => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= SYRINGE_MAX;
const isAbove0 = (value: unknown): boolean => isNumber(value) && (value as number) > 0;
const isScratch = (value: unknown): value is Scratch =>
  record(value) && isNumber(value.circle) && Array.isArray(value.lines) && value.lines.every((line) => record(line) && isText(line.t) && (line.c === 0 || line.c === 1));

/**
 * Each activity's answer fields in `solution`, under the engine's own names, and what each must be before a problem is
 * played. The format also calls the syringe's `targetV` by the name `target`, so that is read too, but never written.
 */
const SOLUTION: Record<ActivityId, Record<string, (value: unknown, item: Obj) => boolean>> = {
  'step-builder': { rightFactor: isTile, result: isNumber, feedRight: isText, feedWrong: isText },
  'measure-it': { targetV: isReading, feedRight: isText },
  pump: { feedRight: isText },
  'is-this-safe': { rightIndex: isPlaceIn('options'), why: isTexts },
  quiz: { rightIndex: isPlaceIn('choices'), feedRight: isText, feedWrong: isText },
};
/** What an activity's other fields must be for any answer to be right: a unit that is offered, and a rate that can be worked out. */
const PLAYABLE: Partial<typeof SOLUTION> = {
  'step-builder': { unit: isOneOf('units') },
  pump: { volume: isAbove0, hours: isAbove0, dropFactor: isAbove0 },
};

/** What is left of the fields that work the answer out, for an item that is not a sample. The format requires the fields. */
function withoutWorking(activity: ActivityId, fields: Obj): Obj {
  switch (activity) {
    case 'step-builder': return { ...fields, methods: [] };
    case 'pump': return { ...fields, notes: { ...(fields.notes as Obj), drop: '', bedside: '', checkLine: '', mathLine: '', gttLine: '' } };
    case 'is-this-safe': return { ...fields, steps: [] };
    // A crossed-out choice is one the problem says is wrong.
    case 'quiz': return { ...fields, crossed: [] };
    case 'measure-it': return { ...fields, setup: '' };
  }
}

export function problemToItem(problem: Problem, { now, sample }: Pick<NewSet, 'now' | 'sample'>): MathItem {
  const { id, activity, scratch, ...rest } = problem;
  const answers = Object.keys(SOLUTION[activity]);
  const hidden = new Set(answers);
  const fields = Object.fromEntries(Object.entries(rest).filter(([key, value]) => !hidden.has(key) && value !== undefined));
  const base: ItemBase = { id, kind: 'math', status: sample ? 'sample' : 'draft', tags: [], sourceIds: [], created: now, updated: now };
  // The sample handwriting shows the working and the answer, so it is part of the solution.
  const solution = { ...Object.fromEntries(answers.map((name) => [name, (rest as Obj)[name]])), scratch };
  return { ...base, activity, ...(sample ? { ...fields, solution } : withoutWorking(activity, fields)) } as MathItem;
}

const ITEM_FIELDS: readonly string[] = [
  'kind', 'status', 'tags', 'scope', 'sourceIds', 'hint', 'created', 'updated', 'derivedFrom', 'ext', 'solution',
] satisfies Array<keyof MathItem>;

/** The problem an item holds, or null when it is not a sample, has no complete solution, or no answer to it could be right. */
export function itemToProblem(item: MathItem): Problem | null {
  if (item.status !== 'sample' || !record(item.solution) || !Object.hasOwn(SOLUTION, item.activity)) return null;
  const { target, ...named } = item.solution;
  const solution: Obj = { targetV: target, ...named };
  const answers = Object.entries(SOLUTION[item.activity]);
  if (!answers.every(([name, fits]) => fits(solution[name], item))) return null;
  const fields = item as unknown as Obj;
  if (!Object.entries(PLAYABLE[item.activity] ?? {}).every(([name, fits]) => fits(fields[name], fields))) return null;
  return {
    ...Object.fromEntries(Object.entries(item).filter(([key]) => !ITEM_FIELDS.includes(key))),
    ...Object.fromEntries(answers.map(([name]) => [name, solution[name]])),
    scratch: isScratch(solution.scratch) ? solution.scratch : { lines: [], circle: -1 },
  } as unknown as Problem;
}

export function problemsToSet(problems: readonly Problem[], info: NewSet): StudySet {
  const { id, title, now, sample } = info;
  return {
    format: 'cueory-study-set', version: 1, id, title, description: '', language: 'en', created: now, updated: now,
    author: { name: '', origin: sample ? 'cueory-sample' : 'user' }, sample, scope: { course: '', module: '', objectives: [] },
    tags: [], sources: [], assets: [], items: problems.map((problem) => problemToItem(problem, info)),
  };
}

export interface ProblemsView {
  problems: Problem[];
  /** Ids of the items math practice cannot play: another kind, not a sample, or no answer that could be right. They stay in the set. */
  skipped: string[];
}

/** The problems the browser can check. Only a sample set has any. */
export function setToProblems(set: StudySet): ProblemsView {
  const problems: Problem[] = [];
  const skipped: string[] = [];
  const isMath = (item: StudyItem): item is MathItem => item.kind === 'math';
  for (const item of set.items) {
    const problem = set.sample && isMath(item) ? itemToProblem(item) : null;
    if (problem) problems.push(problem);
    else skipped.push(item.id);
  }
  return { problems, skipped };
}

/* ---- the sample file, content/samples/math-practice.json ---- */

export function practiceToSet(file: PracticeSamples, now: string): StudySet {
  if (file.status !== 'sample') throw new Error('only sample math problems can go in a study set file.');
  const { problems, ...about } = file;
  return {
    ...problemsToSet(Object.values(problems), { id: `set-${file.id}`, title: file.label, now, sample: true }),
    ext: { mathPractice: about },
  };
}

/**
 * The sample file a set was made from, with the set's present problems. The file holds one problem for
 * each activity; `skipped` names every other item. Null when it did not come from one, or an activity has no problem.
 */
export function setToPractice(set: StudySet): { file: PracticeSamples; skipped: string[] } | null {
  const about = set.ext?.mathPractice;
  if (!set.sample || !record(about) || !record(about.activities)) return null;
  const { problems } = setToProblems(set);
  const found = Object.keys(about.activities).map((activity) => problems.find((problem) => problem.activity === activity));
  if (found.length === 0 || found.some((problem) => problem === undefined)) return null;
  const kept = new Set(found.map((problem) => problem!.id));
  return {
    file: { ...about, label: set.title, problems: Object.fromEntries(found.map((problem) => [problem!.activity, problem!])) } as unknown as PracticeSamples,
    skipped: set.items.filter((item) => !kept.has(item.id)).map((item) => item.id),
  };
}
