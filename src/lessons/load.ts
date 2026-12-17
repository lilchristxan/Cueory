/**
 * Reads /content and the curriculum map at build time and returns the lesson catalog (Task 300). Pages call this from
 * getStaticPaths; the rules themselves are in catalog.ts so they can be unit tested.
 */
import { getCollection } from 'astro:content';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { titleCase } from '../lib/title-case';
import { parseLessonMap } from '../islands/lessonmap';
import { buildCatalog, type Catalog } from './catalog';
import { loadV4Directory } from './curriculum-v4-load';

let cached: Promise<Catalog> | undefined;

async function load(): Promise<Catalog> {
  const { units: mapUnits, problems: mapProblems } = parseLessonMap(readFileSync(resolve('docs/curriculum/medsurg-lesson-map.csv'), 'utf8'));
  if (mapProblems.length) {
    throw new Error('the curriculum map has problems: ' + mapProblems.map((problem) => `row ${problem.row}: ${problem.message}`).join('; '));
  }
  // The curriculum file keeps its titles lowercase; students see them in Title Case.
  const units = mapUnits.map((unit) => ({
    ...unit,
    title: titleCase(unit.title),
    topics: unit.topics.map((topic) => ({ ...topic, title: titleCase(topic.title), lessons: topic.lessons.map((lesson) => ({ ...lesson, title: titleCase(lesson.title) })) })),
  }));
  const [lessons, cards, fillIn, organizer] = await Promise.all([
    getCollection('lessons'), getCollection('cards'), getCollection('fill-in'), getCollection('organizer'),
  ]);
  const catalog = buildCatalog({ lessons, cards, fillIn, organizer, units, v4: loadV4Directory() });
  if (catalog.problems.length) throw new Error('the lessons in /content cannot be built:\n- ' + catalog.problems.join('\n- '));
  return catalog;
}

/** The catalog, read once per build. */
export function lessonCatalog(): Promise<Catalog> {
  cached ??= load();
  return cached;
}
