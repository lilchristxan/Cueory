import { describe, expect, it } from 'vitest';
import mathCases from '../../content/samples/math-cases.json';
import mathPractice from '../../content/samples/math-practice.json';
import { ACTIVITY_IDS, checkPump, type PumpProblem } from '../../src/lib/math-board/problems';
import { DEFAULT_ROUNDING, type RoundingSettings } from '../../src/lib/math-board/rounding';
import { convertCase, convertMath, type MathDraft, type MathOutcome, type MathTarget } from '../../src/study-set/convert-math';
import {
  CASE_STEP_ANSWER_FIELDS, LIMITS, MATH_ANSWER_FIELDS, type CaseItem, type MathItem, type McqItem, type TermItem, type ClozeItem,
} from '../../src/study-set/types';
import { validate } from '../../src/study-set/validate';

type Obj = Record<string, any>;
const T = '2026-12-18T17:00:00Z';
const TARGETS: MathTarget[] = ['mcq', 'cloze', 'term'];
const TENTHS: RoundingSettings = { ...DEFAULT_ROUNDING, gtt: 'tenth', mlhr: 'tenth' };
const common = (id: string, kind: string) => ({ id, kind, status: 'sample', tags: ['sample'], sourceIds: [], created: T, updated: T });

function split(from: Obj, fields: readonly string[]): { rest: Obj; solution: Obj } {
  const rest: Obj = {}, solution: Obj = {};
  for (const [key, value] of Object.entries(from)) (fields.includes(key) ? solution : rest)[key] = value;
  return { rest, solution };
}

/** The sample problem of `activity` as a study set item, after `change`. */
function math(activity: string, change: (item: Obj) => void = () => {}): MathItem {
  const { rest, solution } = split((mathPractice.problems as Obj)[activity], [...MATH_ANSWER_FIELDS, 'targetV']);
  const item = structuredClone({ ...common(rest.id, 'math'), ...rest, kind: 'math', solution });
  change(item);
  return item as unknown as MathItem;
}

/** The answer fields of a case step, with its two explanations, which say the answer: the case adapter keeps them together. */
const STEP_SOLUTION = [...CASE_STEP_ANSWER_FIELDS, 'feedRight', 'feedWrong'];

/** A sample case as a study set item, in the shape the case adapter writes, after `change`. */
function study(id: string, change: (item: Obj) => void = () => {}): CaseItem {
  const data = mathCases.cases.find((entry) => entry.id === id)!;
  const steps = data.steps.map((step: Obj) => split(step, STEP_SOLUTION));
  const item = structuredClone({
    ...common(data.id, 'case'), title: data.title, caseKind: data.kind, now: data.now, patient: data.patient, order: data.order,
    patients: mathCases.patients, labels: mathCases.labels, rights: mathCases.rights, steps: steps.map((step) => step.rest),
    solution: Object.fromEntries(steps.map((step) => [step.rest.id, step.solution])),
  });
  change(item);
  return item as unknown as CaseItem;
}

/** Problems of a set holding `source` and everything made from it, with ids given the way the general converter does. */
function problems(source: Obj, items: readonly MathDraft[]) {
  return validate({
    format: 'cueory-study-set', version: 1, id: 'set-math-samples', title: 'Math samples', description: '', language: 'en', created: T,
    updated: T, author: { name: '', origin: 'cueory-sample' }, sample: true, scope: { course: '', module: '', objectives: [] },
    tags: [], sources: [], assets: [],
    items: [source, ...items.map((item, i) => ({ ...item, id: `new-${i}`, created: T, updated: T, derivedFrom: source.id }))],
  });
}

function itemsOf(outcome: MathOutcome): MathDraft[] {
  if (outcome.list !== 'converted' && outcome.list !== 'defaulted') throw new Error(`${outcome.list}: ${outcome.reason}`);
  return outcome.items;
}
const first = <T>(outcome: MathOutcome): T => itemsOf(outcome)[0] as unknown as T;
/** What one step of a case became. */
const fromStep = <T>(outcome: MathOutcome, stepId: string): T =>
  itemsOf(outcome).find((item) => (item.ext!.fromCase as Obj).step === stepId) as unknown as T;
const report = (outcome: MathOutcome, stepId: string) => outcome.steps!.find((step) => step.stepId === stepId)!;
const rightText = (item: McqItem) => item.choices.find((choice) => choice.id === item.answer[0])!.text;

describe('math rows', () => {
  it('quiz to mcq: order, art note, choices and feedback carry over', () => {
    const outcome = convertMath(math('quiz'), 'mcq');
    expect(outcome.list).toBe('converted');
    const mcq = first<McqItem>(outcome);
    expect(mcq.stem).toBe('Order: Drug V 15 mg by mouth daily. On hand: 5 mg tablets. Tablet: 5 mg each. Find: How many tablets do you give?');
    expect(mcq.choices.map((choice) => choice.text)).toEqual(['1 tablet', '2 tablets', '3 tablets', '5 tablets']);
    expect(mcq.answer).toEqual(['c']);
    expect(mcq.rationale).toBe('3 tablets is right. 15 mg ÷ 5 mg per tablet = 3 tablets.');
    expect(Object.keys(mcq.choiceRationales)).toEqual(['a', 'b', 'd']);
    expect(mcq.choiceRationales.a).toMatch(/^not yet\./);
  });

  it('is-this-safe to mcq: the whole chart is in the stem', () => {
    const outcome = convertMath(math('is-this-safe'), 'mcq');
    expect(outcome.list).toBe('converted');
    const mcq = first<McqItem>(outcome);
    for (const given of ['Weight: 176 lb', 'Allergies: None known', 'due 0900', 'Drug W 120 mg subcut every 12 hours', '1 mg/kg per dose', '176 lb ÷ 2.2 = 80 kg']) {
      expect(mcq.stem).toContain(given);
    }
    expect(mcq.stem).toMatch(/What do you do\?$/);
    expect(rightText(mcq)).toBe('Hold it and call the prescriber to clarify');
    expect(mcq.rationale).toContain('120 mg ordered, 80 mg expected');
  });

  it('step-builder to mcq: the tray becomes the choices', () => {
    const outcome = convertMath(math('step-builder'), 'mcq');
    expect(outcome.list).toBe('defaulted');
    const mcq = first<McqItem>(outcome);
    for (const given of ['Drug X 500 mg by mouth every 8 hours', '250 mg per 5 mL', 'Given: 500 mg ⁄ 1.', 'to get mL?']) expect(mcq.stem).toContain(given);
    expect(mcq.choices.map((choice) => choice.text)).toEqual(['5 mL ⁄ 250 mg', '250 mg ⁄ 5 mL', '1 g ⁄ 1000 mg', 'every 8 hours ⁄ 1']);
    expect(mcq.answer).toEqual(['a']);
  });

  it('pump to cloze: the engine accepts both answers, under either rounding', () => {
    for (const settings of [DEFAULT_ROUNDING, TENTHS]) {
      const outcome = convertMath(math('pump'), 'cloze', settings);
      expect(outcome.list).toBe('defaulted');
      const texts = itemsOf(outcome).map((item) => (item as ClozeItem).text);
      expect(texts).toHaveLength(2);
      const blanks = texts.map((entry) => /\[\[(.*?)\]\]/.exec(entry)![1]!.split('|'));
      const pump = mathPractice.problems.pump as PumpProblem;
      for (const rate of blanks[0]!) for (const gtt of blanks[1]!) expect(checkPump(pump, { rate, gtt }, settings)).toBe('right');
      for (const entry of texts) expect(entry).toContain('Volume: 1,000 mL. Time: 8 hours.');
      expect(texts[1]).toContain('Tubing: 15 drops per mL.');
    }
    const [rate, drops] = itemsOf(convertMath(math('pump'), 'cloze')) as unknown as ClozeItem[];
    expect(rate!.text).toMatch(/Rounding: whole number\. Rate = \[\[125\]\] mL\/hr$/);
    expect(drops!.text).toMatch(/Rounding: whole number\. Drip rate = \[\[31\]\] gtt\/min$/);
    const tenths = itemsOf(convertMath(math('pump'), 'cloze', TENTHS)) as unknown as ClozeItem[];
    expect(tenths[0]!.text).toContain('[[125.0|125]]');
    expect(tenths[1]!.text).toMatch(/Rounding: nearest tenth\. Drip rate = \[\[31\.3\]\]/);
  });

  it('pump to cloze: the written givens lead to the stored answers, also with a fraction of an hour', () => {
    const cases: Array<[Obj, string]> = [
      [{ volume: 1000, hours: 1 / 3 }, 'Time: 20 minutes.'], [{ volume: 1000, hours: 1 + 1 / 3 }, 'Time: 80 minutes.'],
      [{ volume: 100, hours: 0.5 }, 'Time: 0.5 hours.'], [{ volume: 1000, hours: 0.33337 }, 'Time: 0.33337 hours.'],
      [{ volume: 1234.56789, hours: 0.1 }, 'Volume: 1,234.56789 mL.'], [{ hours: 1, dropFactor: 10.00049 }, 'Tubing: 10.00049 drops per mL.'],
    ];
    for (const [fields, given] of cases) for (const settings of [DEFAULT_ROUNDING, TENTHS]) {
      const items = itemsOf(convertMath(math('pump', (item) => { Object.assign(item, fields); }), 'cloze', settings)) as unknown as ClozeItem[];
      expect(items[1]!.text).toContain(given);
      const read = (pattern: RegExp) => Number(pattern.exec(items[1]!.text)![1]!.replace(/,/g, ''));
      const time = /Time: ([\d.,]+) (hour|minute)/.exec(items[1]!.text)!;
      const written = {
        ...(mathPractice.problems.pump as PumpProblem), volume: read(/Volume: ([\d.,]+) mL/), dropFactor: read(/Tubing: ([\d.,]+) drops/),
        hours: Number(time[1]) / (time[2] === 'minute' ? 60 : 1),
      };
      const [rate, gtt] = items.map((item) => /\[\[([^|\]]*)/.exec(item.text)![1]!);
      expect(checkPump(written, { rate: rate!, gtt: gtt! }, settings)).toBe('right');
    }
    expect(convertMath(math('pump', (item) => { item.volume = 1e-7; }), 'cloze').list).toBe('refused');
  });

  it('measure-it to term: the order, the label and the syringe size, then the volume', () => {
    const outcome = convertMath(math('measure-it'), 'term');
    expect(outcome.list).toBe('defaulted');
    const card = first<TermItem>(outcome);
    for (const given of ['Drug Y 5,000 units subcut every 12 hours', '10,000 units / mL', 'Syringe: 1 mL.', 'How many mL']) expect(card.front).toContain(given);
    expect(card.back).toBe('0.5 mL');
    // The worked setup is a cue the student has to ask for.
    expect(card.front).not.toContain('Setup');
    // The format's own name for the dose is `target`, in the same hundredths of a mL.
    const named = math('measure-it', (item) => { item.solution.target = item.solution.targetV; delete item.solution.targetV; });
    expect(first<TermItem>(convertMath(named, 'term')).back).toBe('0.5 mL');
    // An answer outside `solution{}` is not read.
    const outside = math('measure-it', (item) => { item.targetV = item.solution.targetV; delete item.solution.targetV; });
    expect(convertMath(outside, 'term').list).toBe('refused');
  });
});

describe('case rows', () => {
  const injection = convertCase(study('inj-samplamide'), 'mcq');
  const order = 'Order: samplamide 1,750 units subcut, Left abdomen, every 12 hours. Due 2100.';

  it('pick-supply to mcq: each label is written out, with its expiry', () => {
    const mcq = fromStep<McqItem>(injection, 'inj-samplamide-supply');
    expect(mcq.stem).toBe(`${order} Which vial matches the order for samplamide 1,750 units subcut?`);
    expect(rightText(mcq)).toBe('samplamide Injection; 5,000 units/mL; For subcutaneous use; 1 mL single-dose vial; Single-dose vial. Discard unused portion; expires 04/2081');
    expect(mcq.choices[0]!.text).toContain('expires 06/2024');
  });
  it('pick-syringe to mcq: the vial strength is a given and the markings are in words', () => {
    const mcq = fromStep<McqItem>(injection, 'inj-samplamide-syringe');
    expect(mcq.stem).toContain(order);
    expect(mcq.stem).toContain('5,000 units/mL');
    expect(rightText(mcq)).toBe('1 mL tuberculin syringe, marked every 0.01 mL');
  });
  it('pick-syringe to mcq: a mark of one unit is written in the singular', () => {
    const texts = mathCases.cases.flatMap(({ id }) => {
      const outcome = convertCase(study(id), 'mcq');
      return outcome.list === 'defaulted' ? outcome.items.flatMap((item) => (item.kind === 'mcq' ? item.choices.map((choice) => choice.text) : [])) : [];
    }).filter((text) => text.includes('marked every'));
    expect(texts.some((text) => text.endsWith('marked every 1 unit'))).toBe(true);
    expect(texts.filter((text) => /every 1 units/.test(text))).toEqual([]);
  });
  it('pick-patient to mcq: the bands come from the item’s own patients', () => {
    const mcq = fromStep<McqItem>(injection, 'inj-samplamide-patient');
    expect(mcq.stem).toContain('Chart: RIVERA, Ana M.; born 04/12/1961');
    expect(rightText(mcq)).toBe('RIVERA, Ana M.; born 04/12/1961; MRN 40021873; allergies: latex; room 412A');
    const renamed = study('inj-samplamide', (item) => { item.patients.find((p: Obj) => p.id === 'pt-rivera-ana').mrn = '12345678'; });
    expect(rightText(fromStep(convertCase(renamed, 'mcq'), 'inj-samplamide-patient'))).toContain('MRN 12345678');
  });
  it('pick-time to mcq: clock faces become words', () => {
    const mcq = fromStep<McqItem>(injection, 'inj-samplamide-time');
    expect(mcq.stem).toContain('due at 2100');
    expect(mcq.choices.map((choice) => choice.text)).toEqual([
      'Digital clock showing 9:00 AM', 'Wristwatch showing 9:30', 'Digital clock showing 9:00 PM', 'Wall clock showing 8:10',
    ]);
    expect(rightText(mcq)).toBe('Digital clock showing 9:00 PM');
  });
  it('pick-choice to mcq: the chart and the prepared dose are in the stem', () => {
    const reason = fromStep<McqItem>(injection, 'inj-samplamide-reason');
    expect(reason.stem).toContain('Indication: sample indication: after surgery.');
    expect(rightText(reason)).toBe('Sample indication: after surgery');
    const chart = fromStep<McqItem>(convertCase(study('oral-trainoxin-er'), 'mcq'), 'oral-trainoxin-er-chart');
    for (const given of ['45 mg PO', 'Due 2200', '30 mg', 'It must not be split.']) expect(chart.stem).toContain(given);
  });
  it('draw-dose to term: the order, the vial and the unit, then the target', () => {
    const cards = convertCase(study('inj-samplamide'), 'term');
    expect(cards.list).toBe('defaulted');
    const card = fromStep<TermItem>(cards, 'inj-samplamide-draw');
    for (const given of [order, '5,000 units/mL', '1 mL tuberculin syringe', 'How many mL do you draw up?']) expect(card.front).toContain(given);
    expect(card.back).toBe('0.35 mL');
    const insulin = fromStep<TermItem>(convertCase(study('inj-demozine'), 'term'), 'inj-demozine-draw');
    expect(insulin.front).toContain('How many units do you draw up?');
    expect(insulin.back).toBe('12 units');
  });
  it('count-tablets to term: whole, half and “hold” answers, with the split limit', () => {
    const card = (id: string) => fromStep<TermItem>(convertCase(study(id), 'term'), `${id}-count`);
    expect(card('oral-exemplarin').back).toBe('1½ tablets');
    expect(card('oral-exemplarin').front).toContain('The tablet can be split in half.');
    expect(card('oral-practisol').back).toBe('2 tablets');
    expect(card('oral-practisol').front).toContain('Do not split this tablet. This tablet has no score line.');
    expect(card('oral-trainoxin-er').back).toBe('Hold the dose and ask the pharmacy for a strength that fits.');
    expect(card('oral-trainoxin-er').front).toContain('It must not be split.');
  });
  it('pick-site and check-label: refused with a reason, whatever the target', () => {
    for (const target of TARGETS) {
      const site = report(convertCase(study('inj-samplamide'), target), 'inj-samplamide-site');
      expect(site).toMatchObject({ list: 'refused', reason: expect.stringContaining('body figure') });
      const checks = convertCase(study('checks-exemplarin'), target);
      expect(checks.list).toBe('refused');
      for (const step of checks.steps!) expect(step).toMatchObject({ list: 'refused', reason: expect.stringContaining('label picture') });
    }
    expect(injection.reason).toMatch(/^6 of 8 steps became questions\. Left out: .*Pick the site/);
  });
});

describe('case explanations', () => {
  it('every question and card keeps the explanations of its step, from the solution or from the step', () => {
    for (const data of mathCases.cases) {
      const onStep = study(data.id, (item) => {
        for (const step of item.steps) for (const field of ['feedRight', 'feedWrong']) {
          step[field] = item.solution[step.id][field];
          delete item.solution[step.id][field];
        }
      });
      for (const source of [study(data.id), onStep]) for (const target of ['mcq', 'term'] as const) {
        const outcome = convertCase(source, target);
        for (const item of outcome.list === 'defaulted' ? outcome.items : []) {
          const from = item.ext!.fromCase as Obj;
          const step = data.steps.find((entry) => entry.id === from.step)!;
          if (item.kind === 'mcq') {
            const mcq = item as McqItem;
            expect(mcq.rationale).toBe(step.feedRight);
            expect(mcq.choiceRationales).toEqual(Object.fromEntries(mcq.choices.filter(({ id }) => id !== mcq.answer[0]).map(({ id }) => [id, step.feedWrong])));
          } else {
            expect(from.feedRight).toBe(step.feedRight);
          }
        }
      }
    }
  });
});

describe('refusals and limits', () => {
  it('an item without its solution is refused, never guessed', () => {
    for (const target of TARGETS) {
      for (const activity of ACTIVITY_IDS) {
        expect(convertMath(math(activity, (item) => { delete item.solution; }), target)).toMatchObject({ list: 'refused', reason: expect.stringContaining('answer is not in this set') });
      }
      const outcome = convertCase(study('inj-samplamide', (item) => { delete item.solution; }), target);
      expect(outcome.list).toBe('refused');
      expect(outcome.steps).toHaveLength(8);
    }
  });
  it('a solution that is empty, or answers something else, is refused', () => {
    const rows: Array<[string, MathTarget, Obj]> = [
      ['quiz', 'mcq', { rightIndex: 9 }], ['is-this-safe', 'mcq', {}], ['step-builder', 'mcq', { rightFactor: 'nothing' }],
      ['measure-it', 'term', {}], ['measure-it', 'term', { targetV: 101 }],
    ];
    for (const [activity, target, solution] of rows) {
      expect(convertMath(math(activity, (item) => { item.solution = solution; }), target).list).toBe('refused');
    }
    const outcome = convertCase(study('inj-samplamide', (item) => {
      delete item.solution['inj-samplamide-supply'];
      item.solution['inj-samplamide-patient'] = { answer: 'pt-nobody' };
    }), 'mcq');
    expect(report(outcome, 'inj-samplamide-supply').list).toBe('refused');
    expect(report(outcome, 'inj-samplamide-patient').list).toBe('refused');
    expect(itemsOf(outcome)).toHaveLength(4);
    // Between two marks of the syringe, and half of a tablet that must not be split.
    expect(convertCase(study('inj-samplamide', (item) => { item.solution['inj-samplamide-draw'].target = 0.355; }), 'term').list).toBe('refused');
    expect(convertCase(study('oral-practisol', (item) => { item.solution['oral-practisol-count'].targetHalves = 3; }), 'term').list).toBe('refused');
  });
  it('a syringe step whose vial is unknown is refused', () => {
    const outcome = convertCase(study('inj-samplamide', (item) => {
      item.steps = item.steps.filter((step: Obj) => step.kind === 'pick-syringe');
    }), 'mcq');
    expect(outcome).toMatchObject({ list: 'refused', reason: expect.stringContaining('which label') });
  });
  it('choices that read the same as text are refused', () => {
    expect(convertMath(math('quiz', (item) => { item.choices[0] = '3 Tablets'; }), 'mcq').list).toBe('refused');
    const clocks = study('inj-samplamide', (item) => {
      Object.assign(item.steps.find((step: Obj) => step.kind === 'pick-time').clocks[0], { hour24: 21, face: 'wall' });
    });
    expect(report(convertCase(clocks, 'mcq'), 'inj-samplamide-time')).toMatchObject({ list: 'refused', reason: expect.stringContaining('clocks') });
  });
  it('a pump with no time, or an order with double brackets, is refused', () => {
    expect(convertMath(math('pump', (item) => { item.hours = 0; }), 'cloze').list).toBe('refused');
    expect(convertMath(math('pump', (item) => { item.order[0].v += ' [[note]]'; }), 'cloze').list).toBe('refused');
  });
  it('over a limit of the target kind is tooLong with that limit, never truncated', () => {
    const long = (n: number) => 'x'.repeat(n);
    const quiz = (change: (item: Obj) => void) => convertMath(math('quiz', change), 'mcq');
    expect(quiz((item) => { item.order[0].v = long(1001); })).toMatchObject({ list: 'tooLong', limit: LIMITS.mcq.stem.max });
    expect(quiz((item) => { item.choices[0] = long(301); })).toMatchObject({ list: 'tooLong', limit: LIMITS.mcq.choiceText.max });
    expect(quiz((item) => { item.solution.feedRight = long(1001); })).toMatchObject({ list: 'tooLong', limit: LIMITS.mcq.rationale.max });
    expect(quiz((item) => { item.solution.feedWrong = long(601); })).toMatchObject({ list: 'tooLong', limit: LIMITS.mcq.choiceRationale.max });
    expect(quiz((item) => { item.choices = Array.from({ length: 9 }, (_, i) => `${i} tablets`); })).toMatchObject({ list: 'tooLong', limit: LIMITS.mcq.choices.max });
    expect(convertMath(math('pump', (item) => { item.order[0].v = long(500); }), 'cloze')).toMatchObject({ list: 'tooLong', limit: LIMITS.cloze.text.max });
    expect(convertMath(math('measure-it', (item) => { item.order[0].v = long(600); }), 'term')).toMatchObject({ list: 'tooLong', limit: LIMITS.term.front.max });
    const drug = study('inj-samplamide', (item) => { item.order.drug = long(600); });
    expect(convertCase(drug, 'term')).toMatchObject({ list: 'tooLong', limit: LIMITS.term.front.max });
    const step = study('inj-samplamide', (item) => { item.steps[0].prompt = long(1000); });
    const outcome = convertCase(step, 'mcq');
    expect(report(outcome, 'inj-samplamide-supply')).toMatchObject({ list: 'tooLong', limit: LIMITS.mcq.stem.max });
    expect(itemsOf(outcome)).toHaveLength(5);
  });
});

describe('every sample, to every target', () => {
  /** Which kind each source can become (section 3.5). Everything else is refused. */
  const ROWS: Record<string, MathTarget | null> = {
    quiz: 'mcq', 'is-this-safe': 'mcq', 'step-builder': 'mcq', pump: 'cloze', 'measure-it': 'term',
    'pick-supply': 'mcq', 'pick-syringe': 'mcq', 'pick-patient': 'mcq', 'pick-time': 'mcq', 'pick-choice': 'mcq',
    'draw-dose': 'term', 'count-tablets': 'term', 'pick-site': null, 'check-label': null,
  };
  const madeList = (list: string) => list === 'converted' || list === 'defaulted';

  it('math: valid items of the target kind, or a refusal with a reason; the source is not changed', () => {
    for (const activity of ACTIVITY_IDS) for (const target of TARGETS) for (const settings of [DEFAULT_ROUNDING, TENTHS]) {
      const source = math(activity);
      const before = structuredClone(source);
      const outcome = convertMath(source, target, settings);
      expect(source).toEqual(before);
      expect(outcome.reason).toMatch(/\S/);
      expect(madeList(outcome.list), `${activity} to ${target}`).toBe(ROWS[activity] === target);
      const items = madeList(outcome.list) ? itemsOf(outcome) : [];
      expect(items.every((item) => item.kind === target)).toBe(true);
      expect(problems(source, items)).toEqual([]);
    }
  });

  it('cases: every step is accounted for once, in order, and everything made is valid', () => {
    for (const { id } of mathCases.cases) for (const target of TARGETS) {
      const source = study(id);
      const before = structuredClone(source);
      const outcome = convertCase(source, target);
      expect(source).toEqual(before);
      expect(outcome.steps!.map((step) => step.stepId)).toEqual(source.steps.map((step) => step.id));
      source.steps.forEach((step, i) => {
        const entry = outcome.steps![i]!;
        expect(entry.reason).toMatch(/\S/);
        expect(entry.list, `${step.id} to ${target}`).toBe(ROWS[step.kind] === target ? 'defaulted' : 'refused');
      });
      const items = madeList(outcome.list) ? itemsOf(outcome) : [];
      expect(items.map((item) => (item.ext!.fromCase as Obj).step)).toEqual(outcome.steps!.filter((step) => madeList(step.list)).map((step) => step.stepId));
      expect(items.every((item) => item.kind === target)).toBe(true);
      expect(problems(source, items)).toEqual([]);
      const order = source.order;
      for (const item of items) {
        const asked = (item as McqItem).stem ?? (item as TermItem).front;
        for (const given of [order.drug, order.doseText, order.route, order.frequency, order.scheduled]) expect(asked).toContain(given);
      }
    }
  });

  it('with long text everywhere: still valid or tooLong, and nothing is cut', () => {
    for (const { id } of mathCases.cases) for (const target of TARGETS) for (const n of [100, 250, 400, 800]) {
      const filler = 'y'.repeat(n);
      const source = study(id, (item) => {
        item.order.frequency += filler;
        for (const step of item.steps) item.solution[step.id].feedWrong += filler;
      });
      const outcome = convertCase(source, target);
      expect(outcome.steps).toHaveLength(source.steps.length);
      const items = madeList(outcome.list) ? itemsOf(outcome) : [];
      expect(problems(source, items)).toEqual([]);
      for (const item of items) expect((item as McqItem).stem ?? (item as TermItem).front).toContain(filler);
    }
  });
});
