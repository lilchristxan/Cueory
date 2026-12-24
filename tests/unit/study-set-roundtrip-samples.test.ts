/**
 * Tool, study set, file text, study set, tool: 1,000 seeded documents for the notebook, math practice and the case
 * studies. The math problems and cases are the labeled samples in content/samples with their texts, order and number
 * changed; every number, dose and answer stays as it is in the sample.
 */
import { getSchema, type JSONContent } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import mathCases from '../../content/samples/math-cases.json';
import mathPractice from '../../content/samples/math-practice.json';
import { notebookExtensions } from '../../src/islands/notebook/extensions';
import { exportPagesJson, importMarkdown, type NotebookBackup } from '../../src/islands/notebook/io';
import { addPage, courses, duplicatePage, movePage, renamePage, restorePage, trashPage, type NotebookPage } from '../../src/islands/notebook/pages';
import type { PracticeSamples, Problem } from '../../src/lib/math-board/problems';
import { validateSamples } from '../../src/lib/medkit/casestudy';
import type { CaseSamples, CaseStep } from '../../src/lib/medkit/types';
import { casesToSet, setToCaseFile, setToCases } from '../../src/study-set/adapters/cases';
import { practiceToSet, problemsToSet, setToPractice, setToProblems } from '../../src/study-set/adapters/math';
import { backupToSet, pagesToSet, setToBackup, setToPages } from '../../src/study-set/adapters/notebook';
import { LIMITS } from '../../src/study-set/types';
import { clean, cleanAll, eachSeed, expectReached, now, throughFile, TIME, type Maker } from './study-set-roundtrip';

describe('notebook', () => {
  const schema = getSchema(notebookExtensions());

  function doc(make: Maker): JSONContent | null {
    const words = () => make.text({ min: 1, max: 80 });
    const mark = () => make.pick<{ type: string; attrs?: Record<string, string> }>([{ type: 'bold' }, { type: 'italic' }, { type: 'underline' }, { type: 'strike' }, { type: 'highlight' }, { type: 'link', attrs: { href: 'https://example.org/cafe\u0301?a=1&b=2' } }]);
    const inline = (): JSONContent[] => make.many<JSONContent>(0, 3, () => (make.chance(0.1) ? { type: 'hardBreak' } : { type: 'text', text: words(), ...(make.chance(0.4) ? { marks: [mark()] } : {}) }));
    const paragraph = (): JSONContent => ({ type: 'paragraph', content: inline() });
    const item = (type: string, attrs: JSONContent['attrs'] = {}): JSONContent => ({ type, attrs, content: [paragraph()] });
    const block = (): JSONContent => make.pick<() => JSONContent>([
      paragraph, paragraph,
      () => ({ type: 'heading', attrs: { level: make.int(1, 3) }, content: inline() }),
      () => ({ type: 'bulletList', content: make.many(1, 3, () => item('listItem')) }),
      () => ({ type: 'orderedList', attrs: { start: make.int(1, 9) }, content: make.many(1, 3, () => item('listItem')) }),
      () => ({ type: 'taskList', content: make.many(1, 3, () => item('taskItem', { checked: make.chance(0.5) })) }),
      () => ({ type: 'blockquote', content: [paragraph()] }),
      () => ({ type: 'horizontalRule' }),
      () => ({ type: 'image', attrs: { src: '/learn/cafe\u0301.svg', alt: words() } }),
      () => ({ type: 'toggle', attrs: { open: make.chance(0.5) }, content: [{ type: 'toggleSummary', content: inline() }, { type: 'toggleBody', content: [paragraph()] }] }),
    ])();
    if (make.chance(0.15)) return null;
    // The Markdown import itself stops on a checklist line that holds the rare line separator U+2028, so it gets none here.
    if (make.chance(0.3)) return importMarkdown(make.many(0, 5, () => `${make.pick(['', '# ', '- ', '1. ', '> ', '- [x] ', '**bold** '])}${words().replaceAll('\u2028', ' ')}`).join('\n\n')).doc;
    // Exactly what the open editor hands over, with every default filled in.
    return JSON.parse(JSON.stringify(schema.nodeFromJSON({ type: 'doc', content: make.many(1, 4, block) }).toJSON())) as JSONContent;
  }
  /** Titles of pages: sometimes empty. */
  const title = (make: Maker): string => (make.chance(0.1) ? make.pick(['', '  ']) : make.text(LIMITS.note.title));
  const titleAfter = (text: string): string => (text.trim() === '' ? 'Untitled' : clean(text));
  /** The text of a page is cleaned. Addresses and picture descriptions in `attrs` are copied as they are. */
  const docAfter = (content: JSONContent | null): JSONContent | null => cleanAll(content, ['attrs']);
  /** The Markdown import makes a code mark, which the editor does not have, so the validator names that page. */
  const cannotOpen = (list: ReadonlyArray<{ doc: JSONContent | null }>): string[] =>
    list.flatMap((page, index) => (JSON.stringify(page.doc).includes('{"type":"code"}') ? [`bad-value items[${index}].doc`] : []));

  /** Pages made with the notebook's own actions, on pages that are not in the Trash, as its menus offer them. */
  function notebook(make: Maker): NotebookPage[] {
    let pages: NotebookPage[] = [];
    const course = () => make.pick(courses).id;
    for (let n = make.int(0, 6); n > 0; n -= 1) {
      const live = pages.filter((page) => !page.trashed);
      const parentId = live.length > 0 && make.chance(0.5) ? make.pick(live).id : null;
      pages = addPage(pages, { courseId: course(), parentId, title: title(make), doc: doc(make) }).pages;
    }
    for (let n = make.int(0, 5); n > 0 && pages.length > 0; n -= 1) {
      const page = make.pick(pages);
      if (page.trashed) pages = restorePage(pages, page.id);
      else {
        pages = make.pick([
          () => trashPage(pages, page.id), () => trashPage(pages, page.id), () => movePage(pages, page.id, course()),
          () => renamePage(pages, page.id, title(make)),
          () => (page.title.length <= LIMITS.note.title.max - 5 ? duplicatePage(pages, page.id)!.pages : pages),
        ])();
      }
    }
    // The notebook makes random ids. The same seed must always give the same pages.
    const ids = new Map(pages.map(({ id }, index) => [id, make.id(index)]));
    return pages.map((page) => ({ ...page, id: ids.get(page.id)!, parentId: page.parentId === null ? null : ids.get(page.parentId)! }));
  }

  it('the open pages come back with their ids, courses, parents, Trash and documents', () => {
    const all: NotebookPage[] = [];
    let empty = 0;
    eachSeed((make) => {
      const pages = notebook(make);
      all.push(...pages);
      if (pages.length === 0) empty += 1;
      const set = throughFile(pagesToSet(pages, { id: make.setId(), title: make.text(LIMITS.set.title), now }), cannotOpen(pages));
      const expected = pages.map((page) => ({ ...page, title: titleAfter(page.title), doc: docAfter(page.doc) }));
      expect(setToPages(set)).toStrictEqual({ pages: expected, skipped: [], withDetails: [] });
      const live = expected.filter((page) => !page.trashed);
      expect(setToBackup(set)).toStrictEqual({
        backup: { version: 1, exportedAt: now, pages: live.map((page) => ({ title: page.title, courseId: page.courseId, doc: page.doc })) },
        trashed: expected.filter((page) => page.trashed).map(({ id }) => id), flattened: live.filter(({ parentId }) => parentId !== null).map(({ id }) => id), skipped: [],
      });
    });
    expect(empty).toBeGreaterThan(0);
    expect(all.some((page) => page.trashed && page.parentId !== null)).toBe(true);
    expectReached(all.map((page) => page.title).filter((text) => text.trim() !== ''), LIMITS.note.title);
  }, TIME);

  it('a backup file comes back whole', () => {
    eachSeed((make) => {
      const backup = JSON.parse(exportPagesJson(notebook(make), new Date(Date.UTC(2026, make.int(0, 11), make.int(1, 28))))) as NotebookBackup;
      const set = throughFile(backupToSet(backup, { id: make.setId(), title: make.text(LIMITS.set.title), now }), cannotOpen(backup.pages));
      const pages = backup.pages.map((page) => ({ ...page, title: titleAfter(page.title), doc: docAfter(page.doc) }));
      expect(setToBackup(set)).toStrictEqual({ backup: { ...backup, pages }, trashed: [], flattened: [], skipped: [] });
    });
  }, TIME);
});

type Obj = Record<string, unknown>;

describe('math practice', () => {
  const samples = mathPractice as unknown as PracticeSamples;
  /** Not words: ids, the values and units the engine compares with each other, and the times and fixed words of a chart and a drug label. */
  const FIXED = ['id', 'activity', 'given', 'tray', 'rightFactor', 'unit', 'units', 'roundUnit', 'now', 'scheduled', 'marks', 'band', 'container'];
  /** The units, the sample handwriting, and the chart and drug label are copied into the file as they are, letter for letter. */
  const AS_IS = [...FIXED, 'scratch', 'chart', 'drugLabel'];

  function reworded(make: Maker, value: unknown): unknown {
    if (typeof value === 'string') return make.chance(0.05) ? '' : make.chance(0.3) ? value : make.text({ min: 1, max: 120 });
    if (Array.isArray(value)) return value.map((entry) => reworded(make, entry));
    if (typeof value !== 'object' || value === null) return value;
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, FIXED.includes(key) ? entry : reworded(make, entry)]));
  }
  /** A sample problem with other words, and its lists in another order. The right answer moves with its choice. */
  function problem(make: Maker, from: Problem): Problem {
    const made = reworded(make, from) as Problem;
    const order = (length: number): number[] => make.shuffle(Array.from({ length }, (_, index) => index));
    if (made.activity === 'step-builder') return { ...made, tray: make.shuffle(made.tray), units: make.shuffle(made.units), methods: made.methods.slice(make.int(0, 3)) };
    if (made.activity === 'is-this-safe') {
      const places = order(made.options.length);
      return { ...made, options: places.map((at) => made.options[at]!), rightIndex: places.indexOf(made.rightIndex), why: make.chance(0.2) ? [] : made.why };
    }
    if (made.activity === 'quiz') {
      const places = order(made.choices.length);
      return { ...made, choices: places.map((at) => made.choices[at]!), rightIndex: places.indexOf(made.rightIndex), crossed: made.crossed.map((at) => places.indexOf(at)) };
    }
    const { trail: _, ...plain } = made;
    return (make.chance(0.3) ? { ...plain, scratch: { lines: [], circle: -1 } } : made) as Problem;
  }

  it('the sample file comes back whole, with any of its activities', () => {
    eachSeed((make) => {
      const activities = make.shuffle(Object.values(samples.problems)).slice(0, make.int(0, 5));
      const file = {
        ...(reworded(make, { modules: samples.modules }) as Obj), id: make.id(make.int(0, 99), LIMITS.set.id.max - 'set-'.length).padEnd(4, 'x'), status: 'sample', label: make.text(LIMITS.set.title),
        activities: Object.fromEntries(activities.map(({ activity }) => [activity, { name: make.text() }])),
        problems: Object.fromEntries(activities.map((from) => [from.activity, problem(make, from)])), pages: samples.pages,
      } as unknown as PracticeSamples;
      const set = throughFile(practiceToSet(file, now));
      expect(set.title).toBe(clean(file.label));
      // Everything but the problems is kept in `ext`, word for word. A file needs at least one activity.
      // The label is the set's title.
      const expected = { file: { ...file, label: clean(file.label), problems: cleanAll(file.problems, AS_IS) }, skipped: [] };
      expect(setToPractice(set)).toStrictEqual(activities.length === 0 ? null : expected);
    });
  }, TIME);

  it('any list of sample problems comes back whole, and problems that are not samples give nothing back', () => {
    eachSeed((make) => {
      const problems = make.many(0, 6, (index) => ({ ...problem(make, make.pick(Object.values(samples.problems))), id: make.id(index) }));
      const info = { id: make.setId(), title: make.text(LIMITS.set.title), now };
      expect(setToProblems(throughFile(problemsToSet(problems, { ...info, sample: true })))).toStrictEqual({ problems: cleanAll(problems, AS_IS), skipped: [] });
      expect(setToProblems(throughFile(problemsToSet(problems, { ...info, sample: false })))).toStrictEqual({ problems: [], skipped: problems.map(({ id }) => id) });
    });
  }, TIME);
});

describe('case studies', () => {
  const samples = mathCases as unknown as CaseSamples;

  /** Some of the sample cases, in another order and with other words. The case file's own rules must accept the result. */
  function caseFile(make: Maker): CaseSamples {
    const words = (old: string): string => (make.chance(0.3) ? old : make.text({ min: 1, max: 120 }));
    const file = structuredClone(samples);
    for (const right of file.rights) right.name = words(right.name);
    // An order's drug starts with its label's name, so both change together.
    const names = new Map(file.labels.map(({ generic }) => [generic.toLowerCase(), make.chance(0.5) ? generic : `${make.text({ min: 1, max: 40 })} drug`]));
    file.labels = make.shuffle(file.labels).map((label) => ({
      ...label, generic: names.get(label.generic.toLowerCase())!, contents: words(label.contents), maker: words(label.maker), lot: words(label.lot), marks: make.shuffle(label.marks),
      ...(label.storage === undefined ? {} : { storage: words(label.storage) }),
    }));
    file.patients = make.shuffle(file.patients).map((patient) => ({ ...patient, name: words(patient.name), mrn: words(patient.mrn), allergies: make.chance(0.5) ? [] : make.many(1, 3, () => make.text()) }));
    file.cases = make.shuffle(file.cases).slice(0, make.chance(0.05) ? file.cases.length : make.int(0, 3)).map((study) => {
      const old = [...names.keys()].find((name) => study.order.drug.toLowerCase().startsWith(name))!;
      const steps = study.steps.map((step) => {
        const next = { ...step, title: words(step.title), prompt: words(step.prompt), feedRight: words(step.feedRight), feedWrong: words(step.feedWrong) } as CaseStep;
        if (next.kind === 'pick-supply' || next.kind === 'pick-patient') next.options = make.shuffle(next.options);
        if (next.kind === 'pick-syringe') next.options = make.shuffle(next.options);
        if (next.kind === 'pick-time') next.clocks = make.shuffle(next.clocks);
        if (next.kind === 'pick-choice') next.options = make.shuffle(next.options).map(({ id, text }) => ({ id, text: words(text) }));
        if (next.kind === 'check-label') next.moment = words(next.moment);
        if (next.kind === 'count-tablets') Object.assign(next, { holdText: words(next.holdText), splitRefused: words(next.splitRefused) });
        return next;
      });
      const { order } = study;
      return {
        ...study, title: words(study.title), order: { ...order, drug: `${names.get(old)!}${order.drug.slice(old.length)}`, frequency: words(order.frequency), indication: words(order.indication), prescriber: words(order.prescriber) },
        // The three label checks are numbered, so they stay in order.
        steps: study.kind === 'three-checks' ? steps : make.shuffle(steps),
      };
    });
    return validateSamples(file);
  }

  it('the case file comes back whole, and every case plays from its own item', () => {
    eachSeed((make) => {
      const file = caseFile(make);
      const set = throughFile(casesToSet(file, now));
      const named = new Set(file.cases.flatMap(({ patient, steps }) => [patient, ...steps.flatMap((step) => [
        ...('label' in step ? [step.label] : []), ...(step.kind === 'pick-supply' || step.kind === 'pick-patient' ? step.options : []),
      ])]));
      // Explanations live in `solution`, and labels and patients no case names live in `ext`. json.ts copies both as they are.
      const cases = cleanAll(file.cases, ['feedRight', 'feedWrong']);
      const labels = file.labels.map((label) => (named.has(label.id) ? cleanAll(label, ['ndc', 'lot', 'exp']) : label));
      const patients = file.patients.map((patient) => (named.has(patient.id) ? cleanAll(patient, ['mrn', 'dob']) : patient));
      const rights = cleanAll(file.rights);
      // A file needs at least one case.
      expect(setToCaseFile(set)).toStrictEqual(cases.length === 0 ? null : { file: { ...file, rights, labels, patients, cases }, skipped: [] });
      const view = setToCases(set);
      expect(view.skipped).toEqual([]);
      expect(view.cases.map(({ study }) => study)).toStrictEqual(cases);
    });
  }, TIME);
});
