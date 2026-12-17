/**
 * The labeled sample behind /preview/pre-test, served as a static JSON file so the page's HTML holds no questions or
 * answers. It reuses the existing sample picnic module (src/samples/preview, everyday content, nothing clinical): only
 * its "diagnostic" and "adaptive" items at the understand and apply levels, never the reserved "exam" or "practice" items.
 * Real questions never take this path: their answers are checked by the database's check_answer (D-33).
 */
import type { APIRoute } from 'astro';
import picnicRaw from '../../../samples/preview/picnic-module.json';
import { sampleModuleSchema } from '../../../islands/adaptive-learning/module-path-preview-schema';

export const GET = (() => {
  const sample = sampleModuleSchema.parse(picnicRaw);
  const course = 'sample-picnic';
  const topics = sample.concepts.map((concept) => ({
    id: concept.id, title: concept.title, lessons: [`pic-${concept.id}`], href: '/preview/module-path',
  }));
  const items = sample.items
    .filter((item) => (item.role === 'diagnostic' || item.role === 'adaptive') && (item.level === 'understand' || item.level === 'apply'))
    .map((item) => ({
      id: item.id, topic: item.concept, lesson: `pic-${item.concept}`, level: item.level, options: item.choices.length,
      prompt: item.prompt, choices: item.choices, answer: item.answer,
    }));
  return new Response(JSON.stringify({ unit: { id: sample.id, title: sample.title, course, href: '/preview/module-path', topics }, items }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}) satisfies APIRoute;
