import { describe, expect, it } from 'vitest';
import fillIn from '../../content/fill-in/study-skills-01.json';
import labelIt from '../../content/label-it/study-skills-01.json';
import organizer from '../../content/organizer/study-skills-01.json';
import questions from '../../content/questions/study-skills-01.json';
import mathCases from '../../content/samples/math-cases.json';
import mathPractice from '../../content/samples/math-practice.json';
import { CASE_STEP_ANSWER_FIELDS, LIMITS, MATH_ANSWER_FIELDS } from '../../src/study-set/types';
import type { ActivityId, Problem as MathProblem } from '../../src/lib/math-board/problems';
import { problemsToSet, withoutWorking } from '../../src/study-set/adapters/math';
import { parse } from '../../src/study-set/json';
import { validate, type Problem, type ProblemCode } from '../../src/study-set/validate';

type Obj = Record<string, any>;
const T = '2026-12-18T17:00:00Z';
const common = (id: string, kind: string) => ({ id, kind, status: 'sample', tags: [], sourceIds: [], created: T, updated: T });

/** Moves the named answer fields of `from` into a `solution{}`. */
function split(from: Obj, fields: readonly string[]): { rest: Obj; solution: Obj } {
  const rest: Obj = {}, solution: Obj = {};
  for (const [key, value] of Object.entries(from)) (fields.includes(key) ? solution : rest)[key] = value;
  return { rest, solution };
}

/** A valid sample set with one item of every kind, built only from the samples in content/. */
function validSet(): Obj {
  const question = questions.items[0]!;
  const sata = questions.items.find((item) => item.type === 'sata')!;
  const sample = labelIt.image;
  const mathQuiz = split((mathPractice.problems as Obj).quiz, MATH_ANSWER_FIELDS);
  const caseData = mathCases.cases[0]!;
  const steps = caseData.steps.map((step: Obj) => split(step, CASE_STEP_ANSWER_FIELDS));
  return structuredClone({
    format: 'cueory-study-set', version: 1, id: 'set-study-skills-01', title: 'Study skills sample', description: '',
    language: 'en', created: T, updated: T, author: { name: '', origin: 'cueory-sample' }, sample: true,
    scope: { course: 'fundamentals', module: '', objectives: [] }, tags: [],
    sources: [{ id: 's1', title: 'Sample source', url: 'https://example.org/sample', license: 'CC BY 4.0' }],
    assets: [{ id: 'img1', kind: 'image', path: sample.src, alt: sample.alt, width: sample.width, height: sample.height, credit: sample.credit }],
    items: [
      { ...common('term-1', 'term'), sourceIds: ['s1'], front: 'Bees make this from flowers.', back: 'honey', blank: 'honey', image: 'img1' },
      {
        ...common(question.id, 'mcq'), stem: question.stem, answerType: 'single', choices: question.choices, answer: question.key,
        rationale: '', choiceRationales: question.rationales,
      },
      { ...common(sata.id, 'mcq'), stem: sata.stem, answerType: 'multiple', choices: sata.choices, answer: sata.key, rationale: '', choiceRationales: {} },
      { ...common('cloze-1', 'cloze'), text: fillIn.items[0]!.sentence, distractors: ['wax'] },
      {
        ...common('occlusion-1', 'occlusion'), asset: 'img1', mode: 'all', texts: [],
        masks: labelIt.labels.map((label) => ({ id: label.id, shape: 'rect', x: label.x / 100, y: label.y / 100, w: label.w / 100, h: label.h / 100, answer: label.text })),
      },
      { ...common('sort-1', 'sort'), groups: organizer.groups, entries: organizer.items },
      {
        ...common('diagram-1', 'diagram'),
        shapes: [
          { id: 's1', kind: 'box', x: 0, y: 0, w: 120, h: 60, text: 'apple' },
          { id: 's2', kind: 'rounded', x: 200, y: 0, w: 120, h: 60, text: 'fruit' },
        ],
        links: [{ id: 'l1', from: 's1', to: 's2', head: 'filled' }],
      },
      { ...common(mathQuiz.rest.id, 'math'), ...mathQuiz.rest, kind: 'math', solution: mathQuiz.solution },
      {
        ...common(caseData.id, 'case'), title: caseData.title, caseKind: caseData.kind, now: caseData.now, patient: caseData.patient,
        order: caseData.order, patients: mathCases.patients, labels: mathCases.labels, rights: mathCases.rights,
        steps: steps.map((step) => step.rest), solution: Object.fromEntries(steps.map((step) => [step.rest.id, step.solution])),
      },
      { ...common('note-1', 'note'), title: 'Bees', doc: { type: 'doc', content: [{ type: 'paragraph' }] }, courseId: 'fundamentals' },
      { ...common('note-2', 'note'), title: 'Honey', doc: null, courseId: 'fundamentals', parentId: 'note-1', trashed: true, trashedAt: T, provenance: { path: '/learn/study-skills/', title: 'Study skills' } },
    ],
  });
}

const item = (set: Obj, kind: string, n = 0): Obj => set.items.filter((entry: Obj) => entry.kind === kind)[n];

function problemsAfter(change: (set: Obj) => void): Problem[] {
  const set = validSet();
  change(set);
  return validate(set);
}
function codes(change: (set: Obj) => void): string[] {
  return problemsAfter(change).map((problem) => `${problem.code} ${problem.path}`);
}
function expectOnly(change: (set: Obj) => void, code: ProblemCode, path: string, level: Problem['level'] = 'error'): void {
  const found = problemsAfter(change);
  expect(found.map((problem) => `${problem.code} ${problem.path}`)).toEqual([`${code} ${path}`]);
  expect(found[0]!.level).toBe(level);
  expect(found[0]!.message).toMatch(/\S/);
}
const chars = (n: number, ch = 'x') => ch.repeat(n);

describe('study set: a valid set', () => {
  it('has no problems, built from the content samples', () => {
    expect(validate(validSet())).toEqual([]);
  });
  it('never throws and reports everything at once', () => {
    for (const value of [null, undefined, 3, 'set', [], {}]) expect(() => validate(value)).not.toThrow();
    expect(validate({}).length).toBeGreaterThan(5);
  });
  it('keeps an unknown kind without checking anything but its id', () => {
    expect(codes((set) => set.items.push({ id: 'later-1', kind: 'flowchart', whatever: true }))).toEqual([]);
    expect(codes((set) => set.items.push({ id: 'term-1', kind: 'flowchart' }))).toEqual(['duplicate-id items[11].id']);
  });
});

/** "at, one under, one over" for both ends of a text limit. */
function textLimit(name: string, range: { min: number; max: number }, put: (set: Obj, n: number) => void, path: string): void {
  describe(`${name} (${range.min} to ${range.max} characters)`, () => {
    it('accepts the limits and the values just inside them', () => {
      for (const n of new Set([range.min, range.min + 1, range.max - 1, range.max])) expect(codes((set) => put(set, n))).toEqual([]);
    });
    it('is too long one over the maximum', () => {
      expectOnly((set) => put(set, range.max + 1), 'too-long', path);
    });
    if (range.min > 0) {
      it('is too short one under the minimum', () => {
        expectOnly((set) => put(set, range.min - 1), 'too-short', path);
      });
    }
  });
}

/** "at, one under, one over" for both ends of a list limit. */
function listLimit(name: string, range: { min: number; max: number }, put: (set: Obj, n: number) => void, path: string): void {
  describe(`${name} (${range.min} to ${range.max} entries)`, () => {
    it('accepts the limits and the counts just inside them', () => {
      for (const n of new Set([range.min, range.min + 1, range.max - 1, range.max])) expect(codes((set) => put(set, n))).toEqual([]);
    });
    it('has too many one over the maximum', () => {
      expectOnly((set) => put(set, range.max + 1), 'too-many', path);
    });
    if (range.min > 0) {
      it('has too few one under the minimum', () => {
        expectOnly((set) => put(set, range.min - 1), 'too-few', path);
      });
    }
  });
}

describe('study set: limits', () => {
  textLimit('set id', LIMITS.set.id, (set, n) => { set.id = chars(n, 'a'); }, 'id');
  textLimit('set title', LIMITS.set.title, (set, n) => { set.title = chars(n); }, 'title');
  textLimit('set description', LIMITS.set.description, (set, n) => { set.description = chars(n); }, 'description');
  textLimit('item id', LIMITS.item.id, (set, n) => { item(set, 'term').id = chars(n, 'a'); }, 'items[0].id');
  textLimit('item hint', LIMITS.item.hint, (set, n) => { item(set, 'term').hint = chars(n); }, 'items[0].hint');
  textLimit('term front', LIMITS.term.front, (set, n) => { item(set, 'term').front = chars(n); }, 'items[0].front');
  textLimit('term back', LIMITS.term.back, (set, n) => { const term = item(set, 'term'); term.back = chars(n); delete term.blank; }, 'items[0].back');
  textLimit('mcq stem', LIMITS.mcq.stem, (set, n) => { item(set, 'mcq').stem = chars(n); }, 'items[1].stem');
  textLimit('mcq choice text', LIMITS.mcq.choiceText, (set, n) => { item(set, 'mcq').choices[0].text = chars(n); }, 'items[1].choices[0].text');
  textLimit('mcq rationale', LIMITS.mcq.rationale, (set, n) => { item(set, 'mcq').rationale = chars(n); }, 'items[1].rationale');
  textLimit('mcq choice rationale', LIMITS.mcq.choiceRationale, (set, n) => { item(set, 'mcq').choiceRationales.a = chars(n); }, 'items[1].choiceRationales.a');
  textLimit('cloze text', LIMITS.cloze.text, (set, n) => {
    // Under 5 characters no blank fits, so the shortest real text ("[[a]]") stands in for lengths 1 to 4.
    item(set, 'cloze').text = n === 0 ? '' : n <= 5 ? '[[a]]' : `[[a]]${chars(n - 5)}`;
  }, 'items[3].text');
  textLimit('cloze distractor', LIMITS.cloze.distractor, (set, n) => { item(set, 'cloze').distractors = [chars(n)]; }, 'items[3].distractors[0]');
  textLimit('note title', LIMITS.note.title, (set, n) => { item(set, 'note').title = chars(n); }, 'items[9].title');

  describe('mcq choices (2 to 8 entries)', () => {
    const put = (set: Obj, n: number) => {
      const mcq = item(set, 'mcq');
      mcq.choices = Array.from({ length: n }, (_, i) => ({ id: 'abcdefgh'[i], text: `choice ${i + 1}` }));
      mcq.answer = ['a']; mcq.choiceRationales = {};
    };
    it('accepts 2, 3, 7 and 8', () => { for (const n of [2, 3, 7, 8]) expect(codes((set) => put(set, n))).toEqual([]); });
    it('has too few at 1', () => expectOnly((set) => put(set, 1), 'too-few', 'items[1].choices'));
    // One over (9) is in the edge cases below: a ninth choice cannot have a valid id, so it brings a second problem.
  });
  listLimit('cloze distractors', LIMITS.cloze.distractors, (set, n) => { item(set, 'cloze').distractors = Array.from({ length: n }, (_, i) => `word ${i}`); }, 'items[3].distractors');
  listLimit('sort groups', LIMITS.sort.groups, (set, n) => {
    const sort = item(set, 'sort');
    sort.groups = Array.from({ length: n }, (_, i) => ({ id: `g${i}`, name: `group ${i}` }));
    sort.entries = Array.from({ length: 4 }, (_, i) => ({ id: `e${i}`, text: `entry ${i}`, group: 'g0' }));
  }, 'items[5].groups');
  listLimit('sort entries', LIMITS.sort.entries, (set, n) => {
    item(set, 'sort').entries = Array.from({ length: n }, (_, i) => ({ id: `e${i}`, text: `entry ${i}`, group: 'fruit' }));
  }, 'items[5].entries');
});

describe('study set: limit edge cases', () => {
  it('holds 2,000 items of any kinds, and has too many one over', () => {
    const fill = (n: number) => (set: Obj) => { while (set.items.length < n) set.items.push({ id: `more-${set.items.length}`, kind: 'later' }); };
    expect(codes(fill(1999))).toEqual([]);
    expect(codes(fill(2000))).toEqual([]);
    expectOnly(fill(2001), 'too-many', 'items');
  });
  it('counts whitespace-only text as too short', () => {
    expectOnly((set) => { set.title = '   '; }, 'too-short', 'title');
  });
  it('accepts a cloze text that is a single one-letter blank', () => {
    expect(codes((set) => { item(set, 'cloze').text = '[[a]]'; })).toEqual([]);
  });
  it('reports the ninth choice id and the count together', () => {
    const found = codes((set) => {
      const mcq = item(set, 'mcq');
      mcq.choices = Array.from({ length: 9 }, (_, i) => ({ id: 'abcdefghi'[i], text: `choice ${i}` }));
      mcq.choiceRationales = {};
    });
    expect(found).toEqual(['too-many items[1].choices', 'bad-value items[1].choices[8].id']);
  });
});

describe('study set: every problem code', () => {
  it('not-object', () => {
    expect(validate(null).map((p) => p.code)).toEqual(['not-object']);
    expectOnly((set) => { set.items.push('card'); }, 'not-object', 'items[11]');
    expectOnly((set) => { item(set, 'mcq').choices.push(3); }, 'not-object', 'items[1].choices[3]');
  });
  it('wrong-format', () => expectOnly((set) => { set.format = 'cueory-deck'; }, 'wrong-format', 'format'));
  it('unsupported-version', () => {
    expectOnly((set) => { set.version = 2; }, 'unsupported-version', 'version');
    expectOnly((set) => { set.version = '1'; }, 'unsupported-version', 'version');
  });
  it('required', () => {
    expectOnly((set) => { delete set.title; }, 'required', 'title');
    expectOnly((set) => { delete item(set, 'term').back; }, 'required', 'items[0].back');
    expectOnly((set) => { delete item(set, 'case').patient; }, 'required', 'items[8].patient');
  });
  it('wrong-type', () => {
    expectOnly((set) => { set.author.name = 7; }, 'wrong-type', 'author.name');
    expectOnly((set) => { set.items = {}; }, 'wrong-type', 'items');
    expectOnly((set) => { item(set, 'term').tags = ['ok', 4]; }, 'wrong-type', 'items[0].tags[1]');
    expectOnly((set) => { set.assets[0].width = '800'; }, 'wrong-type', 'assets[0].width');
    expectOnly((set) => { set.ext = []; }, 'wrong-type', 'ext');
  });
  it('bad-value', () => {
    expectOnly((set) => { set.author.origin = 'bank'; }, 'bad-value', 'author.origin');
    expectOnly((set) => { item(set, 'term').status = 'live'; }, 'bad-value', 'items[0].status');
    expectOnly((set) => { item(set, 'mcq').answerType = 'sata'; }, 'bad-value', 'items[1].answerType');
    expectOnly((set) => { item(set, 'occlusion').mode = 'some'; }, 'bad-value', 'items[4].mode');
    expectOnly((set) => { item(set, 'math').activity = 'crossword'; }, 'bad-value', 'items[7].activity');
    expectOnly((set) => { item(set, 'note', 1).courseId = 'pharmacology'; }, 'bad-value', 'items[10].courseId');
    expectOnly((set) => { item(set, 'note').doc = { type: 'page' }; }, 'bad-value', 'items[9].doc');
    expectOnly((set) => { item(set, 'diagram').shapes[0].kind = 'star'; }, 'bad-value', 'items[6].shapes[0].kind');
  });
  it('too-short, too-long, too-few, too-many', () => {
    // Covered at every boundary in the limits block; one each here so the list of codes is complete.
    expectOnly((set) => { item(set, 'term').front = ''; }, 'too-short', 'items[0].front');
    expectOnly((set) => { item(set, 'term').front = chars(601); }, 'too-long', 'items[0].front');
    expectOnly((set) => { item(set, 'sort').entries.splice(3); }, 'too-few', 'items[5].entries');
    expectOnly((set) => { item(set, 'cloze').distractors = Array.from({ length: 9 }, (_, i) => `w${i}`); }, 'too-many', 'items[3].distractors');
  });
  it('out-of-range', () => {
    expectOnly((set) => { item(set, 'occlusion').masks[0].x = 1.2; }, 'out-of-range', 'items[4].masks[0].x');
    expectOnly((set) => { item(set, 'occlusion').masks[0].points = [{ x: 0.5, y: -0.1 }]; }, 'out-of-range', 'items[4].masks[0].points[0].y');
    expectOnly((set) => { item(set, 'diagram').shapes[0].w = 10; }, 'out-of-range', 'items[6].shapes[0].w');
    expectOnly((set) => { set.assets[0].height = 0; }, 'out-of-range', 'assets[0].height');
  });
  it('bad-id', () => {
    expectOnly((set) => { set.id = 'Set-With-Capitals'; }, 'bad-id', 'id');
    expectOnly((set) => { item(set, 'term').id = 'term 1'; }, 'bad-id', 'items[0].id');
    expect(codes((set) => { item(set, 'term').id = 'Term_1.v2-a'; })).toEqual([]);
  });
  it('duplicate-id', () => {
    expectOnly((set) => { item(set, 'cloze').id = 'term-1'; }, 'duplicate-id', 'items[3].id');
    expectOnly((set) => { item(set, 'mcq').choices[1].id = 'a'; delete item(set, 'mcq').choiceRationales.b; }, 'duplicate-id', 'items[1].choices[1].id');
    expectOnly((set) => { item(set, 'mcq', 1).answer = ['a', 'a']; }, 'duplicate-id', 'items[2].answer');
    expectOnly((set) => { set.sources.push({ ...set.sources[0] }); }, 'duplicate-id', 'sources[1].id');
    expectOnly((set) => { item(set, 'diagram').links[0].id = 's1'; }, 'duplicate-id', 'items[6].links[0].id');
    expectOnly((set) => { item(set, 'sort').entries[1].id = 'apple'; }, 'duplicate-id', 'items[5].entries[1].id');
  });
  it('bad-time: a day that does not exist', () => {
    for (const day of ['2026-02-31', '2026-02-29', '2026-04-31']) expectOnly((set) => { set.created = `${day}T00:00:00Z`; }, 'bad-time', 'created');
    expect(codes((set) => { set.created = '2028-02-29T23:59:59.999Z'; })).toEqual([]);
  });
  it('bad-time', () => {
    expectOnly((set) => { set.created = '18 Dec 2026'; }, 'bad-time', 'created');
    expectOnly((set) => { item(set, 'term').updated = '2026-13-40T99:00:00Z'; }, 'bad-time', 'items[0].updated');
    expectOnly((set) => { item(set, 'case').now = '8:45 PM'; }, 'bad-time', 'items[8].now');
    expectOnly((set) => { item(set, 'case').now = '2460'; }, 'bad-time', 'items[8].now');
  });
  it('not-https: an address no browser can open', () => {
    for (const url of ['https://[', 'https://?', 'https://#', 'https://a b']) expectOnly((set) => { set.sources[0].url = url; }, 'not-https', 'sources[0].url');
    expect(codes((set) => { set.sources[0].url = 'https://example.org/a b?c=é'; })).toEqual([]);
  });
  it('checks an address in a browser that has no URL.canParse', () => {
    const canParse = Object.getOwnPropertyDescriptor(URL, 'canParse')!;
    try {
      Object.defineProperty(URL, 'canParse', { value: undefined, configurable: true });
      expect(codes((set) => { set.sources[0].url = 'https://example.org/bees'; })).toEqual([]);
    } finally {
      Object.defineProperty(URL, 'canParse', canParse);
    }
  });
  it('not-https', () => {
    expectOnly((set) => { set.sources[0].url = 'http://example.org'; }, 'not-https', 'sources[0].url');
  });
  it('not-same-site', () => {
    for (const path of ['https://example.org/a.svg', '//example.org/a.svg', 'learn/a.svg', 'data:image/png;base64,AAAA']) {
      expectOnly((set) => { set.assets[0].path = path; }, 'not-same-site', 'assets[0].path');
    }
    expectOnly((set) => { item(set, 'note', 1).provenance.path = 'https://example.org'; }, 'not-same-site', 'items[10].provenance.path');
  });
  it('not-same-site: control characters that URL parsing drops', () => {
    for (const space of ['\n', '\t', '\r']) {
      const path = `/${space}/example.org/a.png`;
      expectOnly((set) => { set.assets[0].path = path; }, 'not-same-site', 'assets[0].path');
      expectOnly((set) => { item(set, 'note', 1).provenance.path = path; }, 'not-same-site', 'items[10].provenance.path');
    }
    expectOnly((set) => { set.assets[0].path = '/a\u0000.png'; }, 'not-same-site', 'assets[0].path');
    expectOnly((set) => { set.assets[0].path = '/a\u007F.png'; }, 'not-same-site', 'assets[0].path');
  });
  it('unresolved-reference: every row of the reference table', () => {
    expectOnly((set) => { item(set, 'term').sourceIds = ['s9']; }, 'unresolved-reference', 'items[0].sourceIds[0]');
    expectOnly((set) => { item(set, 'term').image = 'img9'; }, 'unresolved-reference', 'items[0].image');
    expectOnly((set) => { item(set, 'mcq').image = 'img9'; }, 'unresolved-reference', 'items[1].image');
    expectOnly((set) => { item(set, 'occlusion').asset = 'img9'; }, 'unresolved-reference', 'items[4].asset');
    expectOnly((set) => { item(set, 'note', 1).parentId = 'note-9'; }, 'unresolved-reference', 'items[10].parentId');
    expectOnly((set) => { item(set, 'note', 1).parentId = 'term-1'; }, 'unresolved-reference', 'items[10].parentId');
    expectOnly((set) => { item(set, 'note').parentId = 'note-1'; delete item(set, 'note', 1).parentId; }, 'unresolved-reference', 'items[9].parentId');
    expectOnly((set) => { item(set, 'case').patient = 'pt-nobody'; }, 'unresolved-reference', 'items[8].patient');
    expectOnly((set) => { item(set, 'case').steps[0].options[0] = 'label-nothing'; }, 'unresolved-reference', 'items[8].steps[0].options[0]');
    expectOnly((set) => { item(set, 'case').steps[0].right = 'cost'; }, 'unresolved-reference', 'items[8].steps[0].right');
    const patientStep = item(validSet(), 'case').steps.findIndex((step: Obj) => step.kind === 'pick-patient');
    const patientOptions = item(validSet(), 'case').steps[patientStep].options.length;
    expectOnly((set) => { item(set, 'case').steps[patientStep].options.push('pt-nobody'); }, 'unresolved-reference', `items[8].steps[${patientStep}].options[${patientOptions}]`);
    const drawStep = item(validSet(), 'case').steps.findIndex((step: Obj) => step.kind === 'draw-dose');
    expectOnly((set) => { item(set, 'case').steps[drawStep].label = 'label-nothing'; }, 'unresolved-reference', `items[8].steps[${drawStep}].label`);
    expectOnly((set) => { item(set, 'mcq').answer = ['e']; }, 'unresolved-reference', 'items[1].answer[0]');
    expectOnly((set) => { item(set, 'mcq').choiceRationales.e = 'no such choice'; }, 'unresolved-reference', 'items[1].choiceRationales.e');
    expectOnly((set) => { item(set, 'sort').entries[0].group = 'dairy'; }, 'unresolved-reference', 'items[5].entries[0].group');
    expectOnly((set) => { item(set, 'diagram').links[0].to = 's9'; }, 'unresolved-reference', 'items[6].links[0].to');
    expectOnly((set) => { item(set, 'diagram').links[0].from = 's9'; }, 'unresolved-reference', 'items[6].links[0].from');
  });
  it('unresolved-reference: check-label and count-tablets labels', () => {
    const labelCase = mathCases.cases.find((entry) => entry.kind === 'three-checks')!;
    const oralCase = mathCases.cases.find((entry) => entry.kind === 'oral')!;
    for (const source of [labelCase, oralCase]) {
      const stepIndex = source.steps.findIndex((step) => step.kind === 'check-label' || step.kind === 'count-tablets');
      const swap = (set: Obj) => {
        const c = item(set, 'case');
        const steps = source.steps.map((step: Obj) => split(step, CASE_STEP_ANSWER_FIELDS));
        Object.assign(c, structuredClone({ id: source.id, title: source.title, caseKind: source.kind, now: source.now, patient: source.patient, order: source.order, steps: steps.map((s) => s.rest), solution: {} }));
      };
      expect(codes(swap)).toEqual([]);
      expectOnly((set) => { swap(set); item(set, 'case').steps[stepIndex].label = 'label-nothing'; }, 'unresolved-reference', `items[8].steps[${stepIndex}].label`);
    }
  });
  it('mask.group is a grouping key, not a reference', () => {
    expect(codes((set) => { for (const mask of item(set, 'occlusion').masks) mask.group = 'anything'; })).toEqual([]);
  });
  it('answer-count', () => {
    expectOnly((set) => { item(set, 'mcq').answer = ['a', 'b']; }, 'answer-count', 'items[1].answer');
    expectOnly((set) => { item(set, 'mcq').answer = []; }, 'answer-count', 'items[1].answer');
    expectOnly((set) => { item(set, 'mcq', 1).answer = []; }, 'answer-count', 'items[2].answer');
    // A select-all question with one correct choice is valid (section 3.3).
    expect(codes((set) => { item(set, 'mcq', 1).answer = ['a']; })).toEqual([]);
  });
  it('blank-not-in-back', () => expectOnly((set) => { item(set, 'term').blank = 'wax'; }, 'blank-not-in-back', 'items[0].blank'));
  it('no-blank', () => expectOnly((set) => { item(set, 'cloze').text = 'Bees make honey from flowers.'; }, 'no-blank', 'items[3].text'));
  it('refuses a huge cloze without searching it for blanks', () => {
    // The search takes time that grows with the square of the length: about 4 seconds for this one.
    const start = performance.now();
    expectOnly((set) => { item(set, 'cloze').text = '['.repeat(60_000); }, 'too-long', 'items[3].text');
    expect(performance.now() - start).toBeLessThan(1000);
  });
  it('empty-blank', () => {
    expectOnly((set) => { item(set, 'cloze').text = 'Bees make [[]] from flowers.'; }, 'empty-blank', 'items[3].text');
    expectOnly((set) => { item(set, 'cloze').text = 'Bees make [[honey| ]] from flowers.'; }, 'empty-blank', 'items[3].text');
    expect(codes((set) => { item(set, 'cloze').text = 'Bees make [[honey|nectar]] and [[wax]].'; })).toEqual([]);
  });
  it('self-link', () => expectOnly((set) => { item(set, 'diagram').links[0].to = 's1'; }, 'self-link', 'items[6].links[0]'));
  it('nested-note', () => {
    expectOnly((set) => {
      set.items.push({ ...common('note-3', 'note'), title: 'Wax', doc: null, courseId: 'fundamentals', parentId: 'note-2' });
      item(set, 'note', 1).trashed = false; delete item(set, 'note', 1).trashedAt;
    }, 'nested-note', 'items[11].parentId');
  });
  it('course-mismatch', () => expectOnly((set) => { item(set, 'note', 1).courseId = 'med-surg-1'; }, 'course-mismatch', 'items[10].courseId'));
  it('trashed-at-without-trash', () => {
    expectOnly((set) => { item(set, 'note', 1).trashed = false; }, 'trashed-at-without-trash', 'items[10].trashedAt');
    expectOnly((set) => { delete item(set, 'note', 1).trashed; }, 'trashed-at-without-trash', 'items[10].trashedAt');
  });
  it('solution-not-allowed', () => {
    const withoutCase = (set: Obj) => { set.sample = false; set.items.splice(8, 1); item(set, 'math').crossed = []; };
    expect(codes(withoutCase)).toEqual(['solution-not-allowed items[7].solution']);
    expect(codes((set) => { withoutCase(set); delete item(set, 'math').solution; })).toEqual([]);
  });
  it('sample-only: a case is never in a non-sample set, with or without a solution', () => {
    expect(codes((set) => { set.sample = false; item(set, 'math').crossed = []; })).toEqual([
      'solution-not-allowed items[7].solution', 'sample-only items[8]', 'solution-not-allowed items[8].solution',
    ]);
    expectOnly((set) => { set.sample = false; item(set, 'math').crossed = []; delete item(set, 'math').solution; delete item(set, 'case').solution; }, 'sample-only', 'items[8]');
  });
  it('answer-outside-solution', () => {
    for (const field of MATH_ANSWER_FIELDS) {
      expectOnly((set) => { item(set, 'math')[field] = 1; }, 'answer-outside-solution', `items[7].${field}`);
    }
    for (const field of CASE_STEP_ANSWER_FIELDS) {
      expectOnly((set) => { item(set, 'case').steps[0][field] = 'x'; }, 'answer-outside-solution', `items[8].steps[0].${field}`);
    }
  });
  it('missing-original is a warning', () => {
    expectOnly((set) => { item(set, 'cloze').derivedFrom = 'term-gone'; }, 'missing-original', 'items[3].derivedFrom', 'warning');
    expect(codes((set) => { item(set, 'cloze').derivedFrom = 'term-1'; })).toEqual([]);
  });
  it('unsupported-id is a warning for syringes and body sites', () => {
    const syringeStep = item(validSet(), 'case').steps.findIndex((step: Obj) => step.kind === 'pick-syringe');
    const drawStep = item(validSet(), 'case').steps.findIndex((step: Obj) => step.kind === 'draw-dose');
    expectOnly((set) => { item(set, 'case').steps[syringeStep].options[0] = 'std-20ml'; }, 'unsupported-id', `items[8].steps[${syringeStep}].options[0]`, 'warning');
    expectOnly((set) => { item(set, 'case').steps[drawStep].syringe = 'std-20ml'; }, 'unsupported-id', `items[8].steps[${drawStep}].syringe`, 'warning');
    expectOnly((set) => { item(set, 'case').order.site = 'forehead'; }, 'unsupported-id', 'items[8].order.site', 'warning');
    for (const site of [null, 7, { toString: null }]) {
      expectOnly((set) => { item(set, 'case').order.site = site; }, 'wrong-type', 'items[8].order.site');
    }
  });
});

/** The set with its math item replaced by the sample problem of `activity`, answers moved into `solution{}`. */
const withActivity = (activity: string) => (set: Obj) => {
  const { rest, solution } = split((mathPractice.problems as Obj)[activity], MATH_ANSWER_FIELDS);
  set.items[7] = structuredClone({ ...common(rest.id, 'math'), ...rest, kind: 'math', solution });
};

describe('study set: math activity fields', () => {
  const required: Record<string, string[]> = {
    'step-builder': ['label', 'given', 'tray', 'unit', 'units', 'roundUnit', 'methods'],
    'measure-it': ['label', 'alert', 'startV', 'setup', 'idle'],
    pump: ['volume', 'hours', 'dropFactor', 'notes'],
    'is-this-safe': ['patient', 'mar', 'reference', 'referenceStrong', 'steps', 'mathNote', 'options'],
    quiz: ['art', 'choices', 'crossed'],
  };
  for (const [activity, fields] of Object.entries(required)) {
    it(`${activity}: the sample is valid and every one of its own fields is required`, () => {
      expect(codes(withActivity(activity))).toEqual([]);
      for (const field of fields) {
        expectOnly((set) => { withActivity(activity)(set); delete set.items[7][field]; }, 'required', `items[7].${field}`);
      }
    });
  }
  it('measure-it: the dose, targetV, is an answer and belongs in solution{}', () => {
    const { targetV } = mathPractice.problems['measure-it'];
    const set = validSet();
    withActivity('measure-it')(set);
    expect(set.items[7].solution.targetV).toBe(targetV);
    expect(set.items[7].targetV).toBeUndefined();
    expectOnly((s) => { withActivity('measure-it')(s); s.items[7].targetV = targetV; }, 'answer-outside-solution', 'items[7].targetV');
  });
  it('rejects a quiz with only the common fields', () => {
    expect(codes((set) => { set.items[7] = { ...common('quiz-bare', 'math'), activity: 'quiz', order: [], kicker: '' }; })).toEqual([
      'required items[7].art', 'required items[7].choices', 'required items[7].crossed',
    ]);
  });
  it('checks the shapes inside the activity fields', () => {
    expectOnly((set) => { withActivity('step-builder')(set); set.items[7].given.n.value = 5; }, 'wrong-type', 'items[7].given.n.value');
    expectOnly((set) => { withActivity('step-builder')(set); set.items[7].tray[1].id = set.items[7].tray[0].id; }, 'duplicate-id', 'items[7].tray[1].id');
    expectOnly((set) => { withActivity('step-builder')(set); set.items[7].roundUnit = 'cups'; }, 'bad-value', 'items[7].roundUnit');
    expectOnly((set) => { withActivity('step-builder')(set); delete set.items[7].label.name; }, 'required', 'items[7].label.name');
    expectOnly((set) => { withActivity('measure-it')(set); set.items[7].startV = '0'; }, 'wrong-type', 'items[7].startV');
    expectOnly((set) => { withActivity('pump')(set); delete set.items[7].notes.gttLine; }, 'required', 'items[7].notes.gttLine');
    expectOnly((set) => { withActivity('pump')(set); set.items[7].hours = -1; }, 'out-of-range', 'items[7].hours');
    expectOnly((set) => { withActivity('is-this-safe')(set); set.items[7].mar.slots[0].due = 'yes'; }, 'wrong-type', 'items[7].mar.slots[0].due');
    expectOnly((set) => { withActivity('is-this-safe')(set); set.items[7].patient.cells = {}; }, 'wrong-type', 'items[7].patient.cells');
    expectOnly((set) => { item(set, 'math').art = 'dog'; }, 'wrong-type', 'items[7].art');
    expectOnly((set) => { item(set, 'math').choices[0] = 1; }, 'wrong-type', 'items[7].choices[0]');
    expectOnly((set) => { item(set, 'math').crossed = [item(set, 'math').choices.length]; }, 'out-of-range', 'items[7].crossed[0]');
    expectOnly((set) => { item(set, 'math').crossed = [0.5]; }, 'wrong-type', 'items[7].crossed[0]');
    expectOnly((set) => { item(set, 'math').trail = 3; }, 'wrong-type', 'items[7].trail');
  });
});

describe('study set: answers hidden deeper in a math problem or a case', () => {
  const HIDDEN = [...MATH_ANSWER_FIELDS, 'solution'];
  /** Every object inside `value`, with its path from the item. */
  const inside = (value: unknown, path: Array<string | number> = []): Array<Array<string | number>> =>
    (typeof value !== 'object' || value === null ? [] : [...(Array.isArray(value) ? [] : [path]), ...Object.entries(value).flatMap(([key, entry]) => (path.length === 0 && key === 'solution' ? [] : inside(entry, [...path, Array.isArray(value) ? Number(key) : key])))]);
  const written = (index: number, path: Array<string | number>): string => path.reduce<string>((text, key) => (typeof key === 'number' ? `${text}[${key}]` : `${text}.${key}`), `items[${index}]`);
  const put = (index: number, path: Array<string | number>, field: string) => (set: Obj) => { path.reduce<any>((value, key) => value[key], set.items[index])[field] = 1; };
  const fill = (activity: string) => (set: Obj) => {
    withActivity(activity)(set);
    const { patient, order, now } = (mathPractice.problems.pump as Obj).chart as Obj;
    Object.assign(set.items[7], structuredClone({ chart: { patient, order, now }, drugLabel: item(set, 'case').labels[0] }));
  };

  it('are refused in every part of every kind of problem, in a sample set and in any other', () => {
    for (const activity of Object.keys(mathPractice.problems)) {
      const set = validSet();
      fill(activity)(set);
      const paths = inside(set.items[7]);
      for (const part of ['chart', 'chart.order', 'chart.patient', 'drugLabel', ...(activity === 'pump' ? ['notes'] : [])]) expect(paths.map((path) => path.join('.'))).toContain(part);
      for (const path of paths) {
        for (const field of HIDDEN.filter((name) => path.length > 0 || name !== 'solution')) {
          expectOnly((s) => { fill(activity)(s); put(7, path, field)(s); }, 'answer-outside-solution', `${written(7, path)}.${field}`);
        }
      }
      expect(codes((s) => { fill(activity)(s); s.sample = false; s.items.splice(8, 1); delete s.items[7].solution; s.items[7] = withoutWorking(activity as ActivityId, s.items[7]); put(7, ['chart'], 'rightIndex')(s); })).toEqual(['answer-outside-solution items[7].chart.rightIndex']);
    }
  });
  it('are refused in every part of a case', () => {
    for (const path of inside(item(validSet(), 'case'))) {
      for (const field of [...new Set([...HIDDEN, ...CASE_STEP_ANSWER_FIELDS])].filter((name) => path.length > 0 || name !== 'solution')) {
        expectOnly(put(8, path, field), 'answer-outside-solution', `${written(8, path)}.${field}`);
      }
    }
  });
  it('are found in fields this version does not know, once each, and nothing inside the solution counts', () => {
    expectOnly((set) => { item(set, 'math').later = [{ deep: { why: { why: 'x' } } }]; }, 'answer-outside-solution', 'items[7].later[0].deep.why');
    expectOnly((set) => { item(set, 'math').ext = { notes: { result: 4 } }; }, 'answer-outside-solution', 'items[7].ext.notes.result');
    expect(codes((set) => { item(set, 'math').solution.more = { result: 4, solution: {} }; })).toEqual([]);
  });
  it('are found a hundred thousand levels down, and there are no answer fields in other kinds', () => {
    let deep: Obj = { result: 4 };
    for (let level = 0; level < 100_000; level += 1) deep = level % 2 ? { a: deep } : { a: [deep] };
    const set = validSet();
    item(set, 'math').later = deep;
    const found = validate(set);
    expect(found.map((problem) => problem.code)).toEqual(['answer-outside-solution']);
    expect(found[0]!.path.endsWith('.result')).toBe(true);
    expect(codes((s) => { item(s, 'term').ext = { result: 4, solution: {} }; })).toEqual([]);
  });
});

describe('study set: the working of a math problem', () => {
  const WORKING: Record<string, string[]> = {
    'step-builder': ['methods'], pump: ['notes.drop', 'notes.bedside', 'notes.checkLine', 'notes.mathLine', 'notes.gttLine'],
    'is-this-safe': ['steps'], quiz: ['crossed'], 'measure-it': ['setup'],
  };
  const problems = Object.values(mathPractice.problems) as unknown as MathProblem[];
  const written = (activity: string): Obj => structuredClone(problemsToSet(problems.filter((problem) => problem.activity === activity), { id: 'set-not-sample', title: 'Mine', now: T, sample: false })) as unknown as Obj;
  const at = (root: Obj, path: string): any => path.split('.').reduce<any>((value, key) => value[key], root);

  it.each(Object.entries(WORKING))('%s: is refused in a set that is not a sample, field by field, and may stay in a sample', (activity, fields) => {
    expect(validate(written(activity))).toEqual([]);
    const source = (mathPractice.problems as Obj)[activity];
    for (const field of fields) {
      const set = written(activity);
      const keys = field.split('.');
      const holder = keys.length > 1 ? at(set.items[0], keys.slice(0, -1).join('.')) : set.items[0];
      const filled = at(source, field);
      holder[keys.at(-1)!] = filled.length > 0 ? filled : [0];
      expect(validate(set).map(({ code, path }) => `${code} ${path}`), field).toEqual([`solution-not-allowed items[0].${field}`]);
      expect(parse(JSON.stringify(set)).ok).toBe(false);
      expect(validate({ ...set, sample: true })).toEqual([]);
    }
  });
});

describe('study set: answer names in another spelling', () => {
  it('are refused too', () => {
    for (const name of ['RIGHTINDEX', 'right_index', 'right-index', 'Right Index', 'correctIndex', 'correct_index', 'answers', 'Answer', 'Solution', 'feed right']) {
      expectOnly((set) => { item(set, 'math').ext = { [name]: 1 }; }, 'answer-outside-solution', `items[7].ext.${name}`);
      expectOnly((set) => { item(set, 'case').steps[0][name] = 1; }, 'answer-outside-solution', `items[8].steps[0].${name}`);
    }
  });
});

describe('study set: the chart and drug label of a math problem', () => {
  const { patient, order, now } = (mathPractice.problems.pump as Obj).chart as Obj;
  const withChart = (change: (math: Obj) => void) => (set: Obj) => {
    withActivity('pump')(set);
    set.items[7].chart = structuredClone({ patient, order, now });
    set.items[7].drugLabel = structuredClone(item(set, 'case').labels[0]);
    change(set.items[7]);
  };
  it('may be there or not', () => {
    expect(codes(withChart(() => {}))).toEqual([]);
    expect(codes(withChart((math) => { delete math.chart; delete math.drugLabel; }))).toEqual([]);
  });
  it('are checked like those of a case', () => {
    expectOnly(withChart((math) => { math.chart = 'nobody'; }), 'wrong-type', 'items[7].chart');
    expectOnly(withChart((math) => { delete math.chart.patient; }), 'required', 'items[7].chart.patient');
    expectOnly(withChart((math) => { math.chart.patient.allergies = [1]; }), 'wrong-type', 'items[7].chart.patient.allergies[0]');
    expectOnly(withChart((math) => { math.chart.order.dose.unit = 'cups'; }), 'bad-value', 'items[7].chart.order.dose.unit');
    expectOnly(withChart((math) => { math.chart.now = '9 am'; }), 'bad-time', 'items[7].chart.now');
    expectOnly(withChart((math) => { math.drugLabel = []; }), 'wrong-type', 'items[7].drugLabel');
    expectOnly(withChart((math) => { math.drugLabel.marks = ['shiny']; }), 'bad-value', 'items[7].drugLabel.marks[0]');
  });
});

describe('study set: case order, label and step fields', () => {
  const stepOf = (set: Obj, kind: string) => {
    const c = item(set, 'case');
    return c.steps.findIndex((step: Obj) => step.kind === kind);
  };
  /** The set with its case item replaced by the first sample case of `caseKind`. */
  const withCase = (caseKind: string) => (set: Obj) => {
    const source = mathCases.cases.find((entry) => entry.kind === caseKind)!;
    const steps = source.steps.map((step: Obj) => split(step, CASE_STEP_ANSWER_FIELDS));
    Object.assign(item(set, 'case'), structuredClone({ id: source.id, title: source.title, caseKind: source.kind, now: source.now, patient: source.patient, order: source.order, steps: steps.map((s) => s.rest), solution: {} }));
  };
  it('every sample case kind is valid', () => {
    for (const caseKind of ['injection', 'oral', 'three-checks']) expect(codes(withCase(caseKind))).toEqual([]);
  });
  it('rejects an empty order and a label that is only an id', () => {
    const found = codes((set) => { const c = item(set, 'case'); c.order = {}; c.labels = c.labels.map((label: Obj) => ({ id: label.id })); });
    expect(found).toContain('required items[8].order.drug');
    expect(found).toContain('required items[8].order.dose');
    expect(found).toContain('required items[8].order.scheduled');
    expect(found).toContain('required items[8].labels[0].generic');
    expect(found).toContain('required items[8].labels[0].amount');
    expect(found).toContain('required items[8].labels[0].per');
  });
  it('checks the order fields', () => {
    for (const field of ['drug', 'doseText', 'dose', 'route', 'frequency', 'scheduled', 'indication', 'prescriber']) {
      expectOnly((set) => { delete item(set, 'case').order[field]; }, 'required', `items[8].order.${field}`);
    }
    expect(codes((set) => { delete item(set, 'case').order.site; })).toEqual([]);
    expectOnly((set) => { item(set, 'case').order.dose.unit = 'cups'; }, 'bad-value', 'items[8].order.dose.unit');
    expectOnly((set) => { item(set, 'case').order.dose.value = '5'; }, 'wrong-type', 'items[8].order.dose.value');
    expectOnly((set) => { item(set, 'case').order.scheduled = '9 PM'; }, 'bad-time', 'items[8].order.scheduled');
  });
  it('checks the label fields', () => {
    for (const field of ['generic', 'form', 'strength', 'route', 'contents', 'ndc', 'lot', 'exp', 'marks', 'band', 'maker', 'container', 'amount', 'per']) {
      expectOnly((set) => { delete item(set, 'case').labels[0][field]; }, 'required', `items[8].labels[0].${field}`);
    }
    expect(codes((set) => { delete item(set, 'case').labels[0].storage; delete item(set, 'case').labels[0].strengthNote; })).toEqual([]);
    expectOnly((set) => { item(set, 'case').labels[0].marks = ['sparkly']; }, 'bad-value', 'items[8].labels[0].marks[0]');
    expectOnly((set) => { item(set, 'case').labels[0].band = 'gold'; }, 'bad-value', 'items[8].labels[0].band');
    expectOnly((set) => { item(set, 'case').labels[0].container = 'jar'; }, 'bad-value', 'items[8].labels[0].container');
    expectOnly((set) => { item(set, 'case').labels[0].amount.unit = 'cups'; }, 'bad-value', 'items[8].labels[0].amount.unit');
    expectOnly((set) => { item(set, 'case').labels[0].per.unit = 'mg'; }, 'bad-value', 'items[8].labels[0].per.unit');
  });
  it('checks the fields of each step kind', () => {
    const time = (set: Obj) => item(set, 'case').steps[stepOf(set, 'pick-time')];
    expectOnly((set) => { time(set).clocks[0].hour24 = 24; }, 'out-of-range', `items[8].steps[${stepOf(validSet(), 'pick-time')}].clocks[0].hour24`);
    expectOnly((set) => { time(set).clocks[0].minute = 1.5; }, 'wrong-type', `items[8].steps[${stepOf(validSet(), 'pick-time')}].clocks[0].minute`);
    expectOnly((set) => { time(set).clocks[0].face = 'sundial'; }, 'bad-value', `items[8].steps[${stepOf(validSet(), 'pick-time')}].clocks[0].face`);
    expectOnly((set) => { time(set).clocks[1].id = time(set).clocks[0].id; }, 'duplicate-id', `items[8].steps[${stepOf(validSet(), 'pick-time')}].clocks[1].id`);
    const site = stepOf(validSet(), 'pick-site');
    expectOnly((set) => { item(set, 'case').steps[site].view = 'side'; }, 'bad-value', `items[8].steps[${site}].view`);

    const oral = (set: Obj) => { withCase('oral')(set); return item(set, 'case').steps[stepOf(set, 'count-tablets')]; };
    const tabletsAt = (() => { const set = validSet(); withCase('oral')(set); return `items[8].steps[${stepOf(set, 'count-tablets')}]`; })();
    for (const field of ['pill', 'splittable', 'holdText', 'splitRefused']) {
      expectOnly((set) => { delete oral(set)[field]; }, 'required', `${tabletsAt}.${field}`);
    }
    expectOnly((set) => { oral(set).pill.shape = 'star'; }, 'bad-value', `${tabletsAt}.pill.shape`);
    expectOnly((set) => { oral(set).pill.color2 = 'gold'; }, 'bad-value', `${tabletsAt}.pill.color2`);
    expectOnly((set) => { oral(set).pill.scored = 'no'; }, 'wrong-type', `${tabletsAt}.pill.scored`);

    const checks = (set: Obj) => { withCase('three-checks')(set); return item(set, 'case').steps[stepOf(set, 'check-label')]; };
    const checkAt = (() => { const set = validSet(); withCase('three-checks')(set); return `items[8].steps[${stepOf(set, 'check-label')}]`; })();
    expectOnly((set) => { checks(set).check = 4; }, 'out-of-range', `${checkAt}.check`);
    expectOnly((set) => { delete checks(set).moment; }, 'required', `${checkAt}.moment`);
  });
});

describe('study set: note documents', () => {
  const doc = (content: unknown) => (set: Obj) => { item(set, 'note').doc = { type: 'doc', content }; };
  it('accepts the notebook\'s own nodes', () => {
    expect(codes(doc([
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Bees' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Honey', marks: [{ type: 'bold' }, { type: 'highlight' }] }] },
      { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] },
      { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [{ type: 'paragraph' }] }] },
      { type: 'toggle', content: [{ type: 'toggleSummary' }, { type: 'toggleBody', content: [{ type: 'paragraph' }] }] },
    ]))).toEqual([]);
  });
  it('rejects content that is not a node list', () => expectOnly(doc('not a node array'), 'bad-value', 'items[9].doc'));
  it('rejects a node type the notebook does not have', () => expectOnly(doc([{ type: 'codeBlock' }]), 'bad-value', 'items[9].doc'));
  it('rejects an unknown mark', () => expectOnly(doc([{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'code' }] }] }]), 'bad-value', 'items[9].doc'));
  it('rejects nodes in the wrong place', () => {
    expectOnly(doc([{ type: 'text', text: 'loose text' }]), 'bad-value', 'items[9].doc');
    expectOnly(doc([{ type: 'toggle', content: [{ type: 'toggleBody', content: [{ type: 'paragraph' }] }] }]), 'bad-value', 'items[9].doc');
  });
  it('accepts a picture with a path on this site', () => expect(codes(doc([{ type: 'image', attrs: { src: '/learn/a.png' } }]))).toEqual([]));
  it('rejects a picture that is not on this site', () => {
    for (const src of ['https://example.org/picture.png', '//example.org/a.png', 'data:image/png;base64,AAAA', '/\n/example.org/a.png']) {
      expectOnly(doc([{ type: 'image', attrs: { src } }]), 'not-same-site', 'items[9].doc.content[0].attrs.src');
    }
  });
  it('rejects a picture with no path', () => expectOnly(doc([{ type: 'image' }]), 'not-same-site', 'items[9].doc.content[0].attrs.src'));
  it('rejects a link that could run code, and keeps ordinary and unusual ones', () => {
    const link = (href: unknown) => doc([{ type: 'paragraph', content: [{ type: 'text', text: 'Bees', marks: [{ type: 'link', attrs: { href } }] }] }]);
    for (const href of ['javascript:alert(1)', ' JavaScript:alert(1)', 'java\nscript:alert(1)', 'vbscript:x', 'data:text/html,x', 'blob:https://example.org/1', 'filesystem:x', 5, ['javascript:alert(1)'], {}]) {
      expectOnly(link(href), 'bad-value', 'items[9].doc.content[0].content[0].marks[0].attrs.href');
    }
    for (const href of ['https://example.org', '/learn', '#top', 'mailto:a@example.org', 'tel:555', 'file:///C:/syllabus.pdf', 'obsidian://open', 'example.org:8080/a', 'Chapter 3: notes', 'HTTP://example.org', 'learn/javascript:notes', '', null]) expect(codes(link(href)), String(href)).toEqual([]);
  });
  it('finds pictures inside other nodes', () => {
    expectOnly(doc([{ type: 'toggle', content: [{ type: 'toggleSummary' }, { type: 'toggleBody', content: [{ type: 'image', attrs: { src: 'https://example.org/a.png' } }] }] }]), 'not-same-site', 'items[9].doc.content[0].content[1].content[0].attrs.src');
  });
});
