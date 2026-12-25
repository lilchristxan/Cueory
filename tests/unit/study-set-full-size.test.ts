import { describe, expect, it } from 'vitest';
import { parseLine } from '../../src/islands/fillin/model';
import type { Deck } from '../../src/islands/flashcards/deck';
import type { Quiz } from '../../src/islands/practicequiz/quiz';
import { openSource, planFor, viewOf, type Source as StudyAsSource } from '../../src/islands/study-as/plan';
import type { FillInSet } from '../../src/study-set/adapters/fill-in';
import { exportFiles } from '../../src/study-set/exporter';
import { readSource, reportFor } from '../../src/study-set/importer';
import { FORMAT, VERSION, type StudySet } from '../../src/study-set/types';
import { validate } from '../../src/study-set/validate';

const TS = '2026-12-24T00:00:00Z';
const FRUITS = ['Apple', 'Pear', 'Plum', 'Lime', 'Peach', 'Berry', 'Mango', 'Grape'] as const;
const COLOURS = ['Red', 'Blue', 'Green', 'Yellow', 'Orange', 'Violet', 'Ivory', 'Copper'] as const;

function makeDeck(count: number): Deck {
  return {
    title: 'Fruit deck',
    nextId: count + 1,
    cards: Array.from({ length: count }, (_, i) => ({
      id: `card-${i + 1}`,
      front: `${FRUITS[i % FRUITS.length]} item ${i + 1}`,
      back: `${COLOURS[i % COLOURS.length]} label ${i + 1}`,
    })),
  };
}

function makeQuiz(count: number): Quiz {
  return {
    title: 'Colour quiz',
    questions: Array.from({ length: count }, (_, i) => ({
      id: `q-${i + 1}`,
      text: `Which colour matches ${FRUITS[i % FRUITS.length]} ${i + 1}?`,
      image: '',
      choices: [
        { id: 'c1', text: COLOURS[i % COLOURS.length]!, correct: true },
        { id: 'c2', text: COLOURS[(i + 1) % COLOURS.length]!, correct: false },
        { id: 'c3', text: COLOURS[(i + 2) % COLOURS.length]!, correct: false },
        { id: 'c4', text: COLOURS[(i + 3) % COLOURS.length]!, correct: false },
      ],
      explanation: `Sample note ${i + 1}.`,
    })),
  };
}

function makeFillIn(count: number): FillInSet {
  return {
    title: 'Fruit fill-in',
    lines: Array.from({ length: count }, (_, i) =>
      parseLine(`Item ${i + 1}: ${FRUITS[i % FRUITS.length]} is [[${COLOURS[i % COLOURS.length]}]].`, `line-${i + 1}`),
    ),
  };
}

/** Count array element reads on an items array via Proxy to verify work scales linearly (no tight time limits). */
function countItemReads<T>(items: T[]): { proxy: T[]; reads: () => number } {
  let count = 0;
  const proxy = new Proxy(items, {
    get(target, prop, receiver) {
      if (typeof prop === 'string' && /^\d+$/.test(prop)) count += 1;
      return Reflect.get(target, prop, receiver);
    },
  });
  return { proxy, reads: () => count };
}

function reportAccountedCount(report: ReturnType<typeof reportFor>): number {
  return (
    report.carried.length +
    report.filled.length +
    report.refused.length +
    report.full.length +
    report.tooLong.length +
    report.unread.length
  );
}

function planAccountedCount(plan: ReturnType<typeof planFor>): number {
  return plan.converted.length + plan.defaulted.length + plan.refused.length + plan.tooLong.length;
}

describe('full-size 2,000-item study-set tests (import, export, Study this set as)', () => {
  it('exports, re-imports, and validates 2,000 flashcards without mutating the original or losing items', () => {
    const small = makeDeck(200);
    const full = makeDeck(2000);
    const snapshot = structuredClone(full);

    const smallFiles = exportFiles('flashcards', small, { id: 'full-cards-200', now: TS });
    const fullFiles = exportFiles('flashcards', full, { id: 'full-cards-2000', now: TS });

    expect(full).toEqual(snapshot);

    const smallJson = smallFiles.find((f) => f.id === 'json')!;
    const fullJson = fullFiles.find((f) => f.id === 'json')!;
    const fullCsv = fullFiles.find((f) => f.id === 'csv')!;
    expect(fullJson.blocked).toEqual([]);
    expect(fullCsv.blocked).toEqual([]);

    // Output size grows in step with item count (~10x for 200 -> 2,000, well below quadratic 100x).
    const sizeRatio = fullJson.text.length / smallJson.text.length;
    expect(sizeRatio).toBeGreaterThan(8);
    expect(sizeRatio).toBeLessThan(15);

    const readJson = readSource({ name: fullJson.filename, text: fullJson.text }, 'flashcards', { id: 're-cards', now: TS });
    expect(readJson.ok).toBe(true);
    if (!readJson.ok) return;
    const report = reportFor(readJson, 'flashcards');
    expect(report.total).toBe(2000);
    expect(reportAccountedCount(report)).toBe(2000);
    expect(report.carried.length).toBe(2000);
    expect(validate(readJson.set).filter((p) => p.level === 'error')).toEqual([]);

    const readCsv = readSource({ name: fullCsv.filename, text: fullCsv.text }, 'flashcards', { id: 're-cards-csv', now: TS });
    expect(readCsv.ok).toBe(true);
    if (!readCsv.ok) return;
    expect(readCsv.set.items).toHaveLength(2000);
  });

  it('exports and re-imports 2,000 practice-quiz questions without mutating the original or silently dropping items', () => {
    const small = makeQuiz(200);
    const full = makeQuiz(2000);
    const snapshot = structuredClone(full);

    const smallFiles = exportFiles('quiz', small, { id: 'full-quiz-200', now: TS });
    const fullFiles = exportFiles('quiz', full, { id: 'full-quiz-2000', now: TS });

    expect(full).toEqual(snapshot);

    const smallJson = smallFiles.find((f) => f.id === 'json')!;
    const fullJson = fullFiles.find((f) => f.id === 'json')!;
    expect(fullJson.blocked).toEqual([]);

    const sizeRatio = fullJson.text.length / smallJson.text.length;
    expect(sizeRatio).toBeGreaterThan(8);
    expect(sizeRatio).toBeLessThan(15);

    const readJson = readSource({ name: fullJson.filename, text: fullJson.text }, 'quiz', { id: 're-quiz', now: TS });
    expect(readJson.ok).toBe(true);
    if (!readJson.ok) return;
    // With room = 100 (quiz builder cap), 100 carry and 1,900 are explicitly named in `full`.
    const report = reportFor(readJson, 'quiz', 100);
    expect(report.total).toBe(2000);
    expect(reportAccountedCount(report)).toBe(2000);
    expect(report.carried.length).toBe(100);
    expect(report.full.length).toBe(1900);
    expect(validate(readJson.set).filter((p) => p.level === 'error')).toEqual([]);
  });

  it('exports and re-imports 2,000 fill-in lines without mutating the original or losing items', () => {
    const small = makeFillIn(200);
    const full = makeFillIn(2000);
    const snapshot = structuredClone(full);

    const smallFiles = exportFiles('fill-in', small, { id: 'full-fillin-200', now: TS });
    const fullFiles = exportFiles('fill-in', full, { id: 'full-fillin-2000', now: TS });

    expect(full).toEqual(snapshot);

    const smallJson = smallFiles.find((f) => f.id === 'json')!;
    const fullJson = fullFiles.find((f) => f.id === 'json')!;
    expect(fullJson.blocked).toEqual([]);

    const sizeRatio = fullJson.text.length / smallJson.text.length;
    expect(sizeRatio).toBeGreaterThan(8);
    expect(sizeRatio).toBeLessThan(15);

    const readJson = readSource({ name: fullJson.filename, text: fullJson.text }, 'fill-in', { id: 're-fillin', now: TS });
    expect(readJson.ok).toBe(true);
    if (!readJson.ok) return;
    // With room = 300 (fill-in cap), 300 carry and 1,700 are explicitly named in `full`.
    const report = reportFor(readJson, 'fill-in', 300);
    expect(report.total).toBe(2000);
    expect(reportAccountedCount(report)).toBe(2000);
    expect(report.carried.length).toBe(300);
    expect(report.full.length).toBe(1700);
    expect(validate(readJson.set).filter((p) => p.level === 'error')).toEqual([]);
  });

  it('runs "Study this set as..." across flashcards, quiz, and fill-in at 2,000 items with complete accounting, immutability, and linear operation counts', () => {
    const cases: Array<{ source: StudyAsSource; target: 'quiz' | 'fill-in' | 'cards'; expectedCap?: number }> = [
      { source: { tool: 'cards', deck: makeDeck(2000) }, target: 'fill-in', expectedCap: 300 },
      { source: { tool: 'quiz', quiz: makeQuiz(2000) }, target: 'cards' },
      { source: { tool: 'fill-in', fillIn: makeFillIn(2000) }, target: 'cards' },
    ];

    for (const { source, target, expectedCap } of cases) {
      const sourceSnapshot = structuredClone(source);
      const opened = openSource(source, `study-as-${source.tool}`, TS);
      const setSnapshot = structuredClone(opened.set);

      const plan = planFor(opened, target);
      expect(source).toEqual(sourceSnapshot);
      expect(opened.set).toEqual(setSnapshot);
      expect(plan.total).toBe(2000);
      expect(planAccountedCount(plan)).toBe(2000);
      if (expectedCap !== undefined) {
        expect(plan.set.items.length).toBe(expectedCap);
        expect(plan.refused.length).toBe(2000 - expectedCap);
      } else {
        expect(plan.set.items.length).toBe(2000);
      }

      const view = viewOf(plan.set, target);
      expect(view.mode).toBe(target);
    }

    // Operation count check via Proxy on items array: 200 -> 2,000 (10x size) must scale linearly (~10x reads, never ~100x).
    const smallOpened = openSource({ tool: 'fill-in', fillIn: makeFillIn(200) }, 'op-200', TS);
    const fullOpened = openSource({ tool: 'fill-in', fillIn: makeFillIn(2000) }, 'op-2000', TS);

    const cSmall = countItemReads(smallOpened.set.items);
    const cFull = countItemReads(fullOpened.set.items);
    const smallSet: StudySet = { ...smallOpened.set, format: FORMAT, version: VERSION, items: cSmall.proxy };
    const fullSet: StudySet = { ...fullOpened.set, format: FORMAT, version: VERSION, items: cFull.proxy };

    planFor({ ...smallOpened, set: smallSet }, 'cards');
    planFor({ ...fullOpened, set: fullSet }, 'cards');

    const opRatio = cFull.reads() / Math.max(1, cSmall.reads());
    expect(opRatio).toBeGreaterThan(8);
    expect(opRatio).toBeLessThan(15);
  });
});
