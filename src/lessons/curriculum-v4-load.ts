/**
 * Reads curriculum draft 4 from disk for the med-surg I course plan pages (server side only; the parsing itself is
 * the pure loader in curriculum-v4.ts). Titles, scopes and objectives come only from content/curriculum/.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { objectiveSentence, titleCase } from '../lib/title-case';
import type { MapUnit } from '../islands/lessonmap';
import { parseCurriculumV4, parseV4Directory, toMapUnits, type V4Directory } from './curriculum-v4';

export interface PlanObjective { id: string; text: string }
export interface CourseCurriculum {
  /** One unit per module M00 to M17, lessons are the blocks (pointer rows left out). */
  units: MapUnit[];
  /** Objectives by block id (the lesson_id of the units above); blocks without objectives have no entry. */
  objectives: ReadonlyMap<string, readonly PlanObjective[]>;
}

/** Fails the build with every data problem listed, like the legacy map did. */
export function loadCourseCurriculum(): CourseCurriculum {
  const blocks = readFileSync(resolve('content/curriculum/blocks-v4.csv'), 'utf8');
  const pilot = readFileSync(resolve('content/curriculum/objectives-pilot-v4.csv'), 'utf8');
  const { modules, problems } = parseCurriculumV4(blocks, pilot);
  if (problems.length) {
    throw new Error('the curriculum cannot be published: ' + problems.map((problem) =>
      `${problem.file} row ${problem.row}: ${problem.message}`).join('; '));
  }
  const objectives = new Map<string, readonly PlanObjective[]>();
  for (const module of modules) {
    for (const block of module.blocks) {
      if (block.objectives.length) objectives.set(block.id, block.objectives.map(({ id, text }) => ({ id, text: objectiveSentence(text) })));
    }
  }
  const units = toMapUnits(modules).map((unit) => ({
    ...unit,
    title: titleCase(unit.title),
    topics: unit.topics.map((topic) => ({ ...topic, title: titleCase(topic.title), lessons: topic.lessons.map((lesson) => ({ ...lesson, title: titleCase(lesson.title) })) })),
  }));
  return { units, objectives };
}

/** The draft 4 block directory the lesson catalog validates ids against (server side only). */
export function loadV4Directory(): V4Directory {
  return parseV4Directory(readFileSync(resolve('content/curriculum/blocks-v4.csv'), 'utf8'));
}
