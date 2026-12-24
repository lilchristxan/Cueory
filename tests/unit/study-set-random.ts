/**
 * Seeded random study sets for the round-trip tests: the same seed always builds the same set. Every set is valid and
 * uses everyday filler words only; math and case items are copies of the labeled samples in content/samples.
 */
import mathCases from '../../content/samples/math-cases.json';
import mathPractice from '../../content/samples/math-practice.json';
import { withoutWorking } from '../../src/study-set/adapters/math';
import { CASE_STEP_ANSWER_FIELDS, CHOICE_IDS, MATH_ANSWER_FIELDS, type StudySet } from '../../src/study-set/types';

type Obj = Record<string, any>;
export type Random = () => number;

/** A small seeded generator (mulberry32). */
export function seeded(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function split(from: Obj, fields: readonly string[]): { rest: Obj; solution: Obj } {
  const rest: Obj = {}, solution: Obj = {};
  for (const [key, value] of Object.entries(from)) (fields.includes(key) ? solution : rest)[key] = value;
  return { rest, solution };
}

/** Includes a decomposed letter, both kinds of old line end, quotes, markup, emoji and spreadsheet-like text. */
const WORDS = ['apple', 'cafe\u0301', 'pear', 'two\r\nlines', 'old\rline', '"quoted"', '<b>plain</b>', 'naïve', '🍐', '=1+1', 'a|b', '\\', 'tab\there'];

export function randomSet(seed: number): StudySet {
  const random = seeded(seed);
  const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
  const chance = (p: number) => random() < p;
  const pick = <T>(list: readonly T[]): T => list[int(0, list.length - 1)]!;
  const words = (max = 5) => Array.from({ length: int(1, max) }, () => pick(WORDS)).join(' ');
  const many = <T>(min: number, max: number, make: (index: number) => T): T[] => Array.from({ length: int(min, max) }, (_, i) => make(i));
  const time = () => new Date(Date.UTC(2026, int(0, 11), int(1, 28), int(0, 23), int(0, 59), int(0, 59))).toISOString();
  const fraction = () => int(0, 1000) / 1000;
  const box = () => ({ x: fraction(), y: fraction(), w: fraction(), h: fraction() });
  const extra = (depth = 0): unknown => pick<() => unknown>([
    () => words(), () => int(-5, 5), () => null, () => chance(0.5),
    () => (depth > 2 ? [] : many(0, 3, () => extra(depth + 1))),
    () => (depth > 2 ? {} : Object.fromEntries(many(0, 3, (i) => [`${pick(['z', 'a', 'cafe\u0301', '10'])}${i}`, extra(depth + 1)]))),
  ])();

  const sample = chance(0.5);
  const sources = many(0, 3, (i) => ({ id: `s${i}`, title: words(), url: `https://example.org/${i}`, license: words(1) }));
  const assets = many(1, 3, (i) => ({ id: `img${i}`, kind: 'image', path: `/learn/cafe\u0301-${i}.svg`, alt: words(), width: int(1, 900), height: int(1, 900), credit: words(2) }));

  const common = (id: string, kind: string): Obj => ({
    id, kind, status: pick(['draft', 'sample', 'published']), tags: many(0, 3, () => words(1)),
    sourceIds: sources.filter(() => chance(0.4)).map((source) => source.id), created: time(), updated: time(),
    ...(chance(0.2) ? { hint: words() } : {}),
    ...(chance(0.2) ? { scope: { module: words(1), objectives: many(0, 2, () => words(1)) } } : {}),
    ...(chance(0.3) ? { ext: { note: extra(), kept: extra() } } : {}),
    // Not one of version 1's fields.
    ...(chance(0.2) ? { color: extra(), note: extra() } : {}),
  });

  const make: Record<string, (id: string) => Obj> = {
    term: (id) => {
      const back = words();
      return { ...common(id, 'term'), front: words(), back, ...(chance(0.3) ? { blank: back } : {}), ...(chance(0.3) ? { image: pick(assets).id } : {}) };
    },
    mcq: (id) => {
      const choices = CHOICE_IDS.slice(0, int(2, 8)).map((choice) => ({ id: choice, text: words() }));
      const answerType = pick(['single', 'multiple']);
      const answer = answerType === 'single' ? [pick(choices).id] : choices.filter((_, i) => i === 0 || chance(0.4)).map((choice) => choice.id);
      return {
        ...common(id, 'mcq'), stem: words(9), answerType, choices, answer, rationale: chance(0.5) ? words() : '',
        choiceRationales: Object.fromEntries(choices.filter(() => chance(0.5)).map((choice) => [choice.id, words()])),
      };
    },
    cloze: (id) => ({ ...common(id, 'cloze'), text: many(1, 3, () => `the [[${pick(['apple', 'cafe\u0301|cafe', 'pear|plum|fig'])}]]`).join('\r\n'), distractors: many(0, 8, () => words(2)) }),
    occlusion: (id) => ({
      ...common(id, 'occlusion'), asset: pick(assets).id, mode: pick(['all', 'one']),
      masks: many(0, 4, (i) => ({ id: `m${i}`, shape: pick(['rect', 'ellipse', 'polygon']), ...box(), ...(chance(0.3) ? { points: [{ x: 0, y: 1 }], group: words(1), answer: words(1) } : {}) })),
      texts: many(0, 2, (i) => ({ id: `t${i}`, ...box(), text: words() })),
    }),
    sort: (id) => {
      const groups = many(2, 4, (i) => ({ id: `g${i}`, name: words(2) }));
      return { ...common(id, 'sort'), groups, entries: many(4, 12, (i) => ({ id: `e${i}`, text: words(2), group: pick(groups).id })) };
    },
    diagram: (id) => ({
      ...common(id, 'diagram'),
      shapes: many(2, 4, (i) => ({ id: `n${i}`, kind: pick(['box', 'rounded']), x: int(0, 500), y: int(0, 500), w: 120, h: 60, text: words(2) })),
      links: [{ id: 'l1', from: 'n0', to: 'n1', head: pick(['filled', 'open', 'none']) }],
    }),
    math: (id) => {
      const { rest, solution } = split(pick(Object.values(mathPractice.problems)) as Obj, MATH_ANSWER_FIELDS);
      // Only a sample may show an answer or its working.
      return { ...(sample ? rest : withoutWorking(rest.activity, rest)), ...common(id, 'math'), ...(sample ? { solution } : {}) };
    },
    case: (id) => {
      const data = pick(mathCases.cases);
      const steps = data.steps.map((step) => split(step, CASE_STEP_ANSWER_FIELDS));
      return {
        ...common(id, 'case'), title: data.title, caseKind: data.kind, now: data.now, patient: data.patient, order: data.order,
        patients: mathCases.patients, labels: mathCases.labels, rights: mathCases.rights,
        steps: steps.map((step) => step.rest), solution: Object.fromEntries(steps.map((step) => [step.rest.id, step.solution])),
      };
    },
    note: (id) => ({
      ...common(id, 'note'), title: words(3), courseId: pick(['fundamentals', 'med-surg-1', 'anatomy-lab']),
      doc: chance(0.3) ? null : { type: 'doc', content: many(1, 3, () => ({ type: 'paragraph', content: [{ type: 'text', text: words(8) }] })) },
      ...(chance(0.3) ? { trashed: true, trashedAt: time() } : {}),
      ...(chance(0.3) ? { provenance: { path: '/learn/cafe\u0301/', title: words(2) } } : {}),
    }),
    flowchart: (id) => ({ id, kind: 'flowchart', zeta: extra(), alpha: words(), ext: { b: 1, a: words() } }),
  };
  // A real case is never written to a file, so only a sample set gets one.
  const kinds = Object.keys(make).filter((kind) => kind !== 'case' || sample);
  const items = many(0, 8, (i) => make[pick(kinds)]!(`item-${i}`));
  items.forEach((item, i) => { if (i > 0 && chance(0.15) && item.kind !== 'flowchart') item.derivedFrom = 'item-0'; });

  return structuredClone({
    format: 'cueory-study-set', version: 1, id: `set-random-${seed}`, title: words(3), description: chance(0.5) ? words() : '',
    language: 'en', created: time(), updated: time(), author: { name: '', origin: sample ? 'cueory-sample' : 'user' }, sample,
    scope: { course: 'fundamentals', module: '', objectives: many(0, 2, () => words(1)) }, tags: many(0, 3, () => words(1)),
    sources, assets, items, ...(chance(0.4) ? { ext: { later: extra() } } : {}), ...(chance(0.3) ? { later: extra() } : {}),
  }) as unknown as StudySet;
}
