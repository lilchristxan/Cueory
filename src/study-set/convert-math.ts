/**
 * Turns one `math` or `case` item of a study set into `mcq`, `cloze` or `term` items: the math and case rows of
 * docs/proposals/one-study-app.md, section 3.5. Pure functions: the item is never changed, and nothing is read from the
 * clock or from storage (the rounding settings are passed in).
 *
 * Everything made here can be answered on its own: every given the original screen shows is written into the question
 * from the item's own data. What cannot be written as text is refused with a reason, nothing is ever truncated, and an
 * item without its `solution{}` is refused, never guessed. Only sample sets carry a `solution{}` (section 3.8), which
 * `validate.ts` enforces on the set these items go into.
 *
 * `MathOutcome` has the shape a rule of the general converter returns, so its table can call `convertMath` and
 * `convertCase` directly; the caller gives the new items their id, time stamps and `derivedFrom`.
 */
import { normalize } from '../islands/learn';
import {
  dropsText, factorText, pumpDrops, pumpRate, pumpWorked, rateText,
  type LabelCard, type OrderRow, type PumpProblem, type QuizProblem, type SafeProblem, type StepProblem, type SyringeProblem,
} from '../lib/math-board/problems';
import { plainText } from '../lib/math-board/rich';
import { DEFAULT_ROUNDING, ROUNDING_ROWS, type RoundingSettings, type RoundUnit } from '../lib/math-board/rounding';
import { SYRINGE_MAX } from '../lib/math-board/syringe';
import { clockName } from '../lib/medkit/caseui';
import { labelNumber, splitMarks } from '../lib/medkit/labels';
import { SITE_NAMES } from '../lib/medkit/sites';
import { measures, SYRINGE_SPECS } from '../lib/medkit/specs';
import { format12, siteWords } from '../lib/medkit/time';
import type {
  CountTabletsStep, DrawDoseStep, DrugLabelData, PatientBand, PickChoiceStep, PickPatientStep, PickSupplyStep, PickSyringeStep,
  PickTimeStep, SyringeSpec,
} from '../lib/medkit/types';
import {
  CHOICE_IDS, LIMITS,
  type CaseItem, type CaseStepData, type ClozeItem, type ItemBase, type MathItem, type McqItem, type TermItem,
} from './types';

export type MathTarget = 'mcq' | 'cloze' | 'term';

type Draft<T extends ItemBase> = Omit<T, 'id' | 'created' | 'updated' | 'derivedFrom'>;
/** A new item before it has its id and time stamps. */
export type MathDraft = Draft<McqItem> | Draft<ClozeItem> | Draft<TermItem>;

/** What happened to one step of a case. */
export interface StepReport {
  stepId: string;
  list: 'converted' | 'defaulted' | 'refused' | 'tooLong';
  reason: string;
  limit?: number;
}

/** `steps` is there for a case only: one entry for every step, in order. */
export type MathOutcome = (
  | { list: 'converted' | 'defaulted'; reason: string; items: MathDraft[] }
  | { list: 'refused'; reason: string }
  | { list: 'tooLong'; reason: string; limit: number }
) & { steps?: StepReport[] };

const refuse = (reason: string): MathOutcome => ({ list: 'refused', reason });
const NO_SOLUTION = 'Its answer is not in this set, so it cannot be converted.';
const BAD_ANSWER = 'Its answer does not match the rest of the question.';

// --- text -------------------------------------------------------------------------------------------------------------

/** The parts as sentences: each one closed with a full stop unless it already ends in punctuation. Empty parts go. */
function say(...parts: Array<string | undefined>): string {
  return parts.map((part) => part?.trim() ?? '').filter(Boolean).map((part) => (/[.?!:]$/.test(part) ? part : `${part}.`)).join(' ');
}

const text = (value: unknown): string => (typeof value === 'string' ? plainText(value).trim() : '');

/** The order card as sentences, with `extra` in front of the row that asks the question. */
function orderCard(rows: readonly OrderRow[], ...extra: string[]): string {
  const line = (row: OrderRow) => `${row.k}: ${row.v}`;
  const asks = (row: OrderRow) => row.v.trim().endsWith('?');
  return say(...rows.filter((row) => !asks(row)).map(line), ...extra, ...rows.filter(asks).map(line));
}

function labelCard(card: LabelCard): string {
  return `${card.tag}: ${[card.name, card.sub, card.strength, card.note].filter(Boolean).join(', ')}`;
}

// --- building and checking --------------------------------------------------------------------------------------------

/** The common fields of `item`, carried to what is made from it, with a note of where it came from in `ext`. */
function base(item: ItemBase, from: Record<string, unknown>): Omit<Draft<ItemBase>, 'kind'> {
  return structuredClone({
    status: item.status,
    tags: item.tags,
    sourceIds: item.sourceIds,
    ...(item.scope ? { scope: item.scope } : {}),
    ...(item.hint !== undefined ? { hint: item.hint } : {}),
    ext: { ...item.ext, ...from },
  });
}

/** The first limit of its own kind that `item` breaks. */
function overLimit(item: MathDraft): number | undefined {
  const sizes: Array<[number, number]> = [];
  if (item.kind === 'term') {
    sizes.push([item.front.length, LIMITS.term.front.max], [item.back.length, LIMITS.term.back.max]);
  } else if (item.kind === 'cloze') {
    sizes.push([item.text.length, LIMITS.cloze.text.max]);
  } else {
    sizes.push([item.stem.length, LIMITS.mcq.stem.max], [item.rationale.length, LIMITS.mcq.rationale.max]);
    for (const choice of item.choices) sizes.push([choice.text.length, LIMITS.mcq.choiceText.max]);
    for (const why of Object.values(item.choiceRationales)) sizes.push([why.length, LIMITS.mcq.choiceRationale.max]);
  }
  return sizes.find(([size, max]) => size > max)?.[1];
}

/** `items` as an outcome, or tooLong when any of them breaks a limit of its kind: all of them are made, or none. */
function made(list: 'converted' | 'defaulted', reason: string, items: MathDraft[]): MathOutcome {
  for (const item of items) {
    const limit = overLimit(item);
    if (limit !== undefined) return { list: 'tooLong', reason: `Part of it would be over the limit of ${limit} characters.`, limit };
  }
  return { list, reason, items };
}

interface Question {
  stem: string;
  /** The choices, in the order the screen shows them. */
  texts: string[];
  /** The index of the right choice. */
  right: number;
  rationale: string;
  /** Shown with every wrong choice, as the screen does. */
  wrong?: string;
}

function question(list: 'converted' | 'defaulted', reason: string, common: ReturnType<typeof base>, q: Question): MathOutcome {
  const { min, max } = LIMITS.mcq.choices;
  if (!Number.isInteger(q.right) || q.right < 0 || q.right >= q.texts.length) return refuse(BAD_ANSWER);
  if (q.texts.length < min) return refuse('It has too few choices to be a question.');
  if (q.texts.length > max) return { list: 'tooLong', reason: `It has more than ${max} choices.`, limit: max };
  if (!q.stem.trim() || q.texts.some((choice) => !choice.trim())) return refuse('Part of it would be empty.');
  if (new Set(q.texts.map(normalize)).size !== q.texts.length) return refuse('Two of its choices read the same once they are written as text.');
  const choices = q.texts.map((choice, i) => ({ id: CHOICE_IDS[i]!, text: choice }));
  const answer = choices[q.right]!.id;
  const wrong = q.wrong ? choices.filter((choice) => choice.id !== answer).map((choice) => [choice.id, q.wrong!]) : [];
  return made(list, reason, [{
    ...common, kind: 'mcq', stem: q.stem, answerType: 'single', choices, answer: [answer], rationale: q.rationale,
    choiceRationales: Object.fromEntries(wrong) as Record<string, string>,
  }]);
}

// --- math -------------------------------------------------------------------------------------------------------------

function quizToMcq(item: MathItem, solution: Partial<QuizProblem>): MathOutcome {
  const p = item as unknown as QuizProblem;
  return question('converted', 'The question and its choices carried over.', base(item, { fromMath: { activity: p.activity } }), {
    stem: orderCard(p.order, `${p.art.name}: ${p.art.note}`),
    texts: p.choices, right: solution.rightIndex ?? -1, rationale: text(solution.feedRight), wrong: text(solution.feedWrong),
  });
}

function safeToMcq(item: MathItem, solution: Partial<SafeProblem>): MathOutcome {
  const p = item as unknown as SafeProblem;
  const { patient, mar } = p;
  return question('converted', 'The chart was written out as text and the choices carried over.', base(item, { fromMath: { activity: p.activity } }), {
    stem: say(
      orderCard(p.order),
      `${patient.tag}: ${patient.name}`,
      ...patient.cells.map((cell) => `${cell.k}: ${cell.v}`),
      `${mar.due}: ${[mar.med, mar.dose, mar.route, mar.freq].filter(Boolean).join(' ')}`,
      mar.slots.length ? `Times: ${mar.slots.map((slot) => `${slot.t} (${slot.due ? 'due now' : 'scheduled'})`).join(', ')}` : '',
      `${p.reference}${p.referenceStrong}`,
      ...p.steps.map((step) => `${step.t}: ${step.m.replace(/\s*\n\s*/g, ', ')}`),
      'What do you do?',
    ),
    texts: p.options, right: solution.rightIndex ?? -1,
    rationale: Array.isArray(solution.why) ? say(...solution.why.map(text)) : '',
  });
}

function stepToMcq(item: MathItem, solution: Partial<StepProblem>): MathOutcome {
  const p = item as unknown as StepProblem;
  return question('defaulted', 'It now asks which factor to use. Working out the number is left out.', base(item, { fromMath: { activity: p.activity } }), {
    stem: say(orderCard(p.order, labelCard(p.label)), `Given: ${factorText(p.given)}`, `Which factor do you multiply by to get ${p.unit}?`),
    texts: p.tray.map((tile) => factorText(tile.factor)),
    right: p.tray.findIndex((tile) => tile.id === solution.rightFactor),
    // `feedRight` is about the number, which this question no longer asks for; the worked lines show the factor in use.
    rationale: say(...p.methods.map((method) => `${method.name}: ${text(method.line)}`)),
    wrong: text(solution.feedWrong),
  });
}

/** The rounding a blank expects, in the words of the settings page. */
function roundingText(unit: RoundUnit, settings: RoundingSettings): string {
  const row = ROUNDING_ROWS.find((entry) => entry.unit === unit)!;
  return `Rounding: ${row.options.find((option) => option.mode === settings[unit])!.label.toLowerCase()}`;
}

/** A given with every digit it has: the answer is worked out from the exact value, so the text must not round it. */
function exactNumber(n: number): string {
  const [whole, decimals] = String(n).split('.');
  return `${Number(whole).toLocaleString('en-US')}${decimals ? `.${decimals}` : ''}`;
}

/** The pump's time: in hours, or in whole minutes when the hours have no short decimal (a third of an hour). */
function timeText(hours: number): string {
  const minutes = Math.round(hours * 60);
  const [n, unit] = Number(hours.toFixed(3)) !== hours && minutes / 60 === hours ? [minutes, 'minute'] : [hours, 'hour'];
  return `Time: ${exactNumber(n)} ${unit}${n === 1 ? '' : 's'}`;
}

/** Two fill-ins, the pump rate and the drops per minute, each with every number it needs. */
function pumpToCloze(item: MathItem, settings: RoundingSettings): MathOutcome {
  const p = item as unknown as PumpProblem;
  if (![p.volume, p.hours, p.dropFactor, pumpRate(p), pumpDrops(p)].every((n) => Number.isFinite(n) && n > 0)) {
    return refuse('Its volume, time and drop factor must all be more than zero.');
  }
  // Far outside any real infusion, JavaScript writes a number with an exponent ("1e-7").
  if ([p.volume, p.hours, p.dropFactor].some((n) => String(n).includes('e'))) return refuse('One of its numbers cannot be written out plainly.');
  const amounts = [`Volume: ${exactNumber(p.volume)} mL`, timeText(p.hours)];
  const worked = pumpWorked(p, settings);
  const blank = (givens: string[], name: string, answer: string, unit: string, line: string): Draft<ClozeItem> => {
    // Zeros after the point do not matter to the pump screen's own check, so both ways of writing the number are right.
    const short = String(Number(answer));
    return {
      ...base(item, { fromMath: { activity: p.activity, worked: line } }), kind: 'cloze', distractors: [],
      text: `${say(orderCard(p.order), ...givens)} ${name} = [[${short === answer ? answer : `${answer}|${short}`}]] ${unit}`,
    };
  };
  const items = [
    blank([...amounts, roundingText('mlhr', settings)], 'Rate', rateText(p, settings), 'mL/hr', worked.mathLine),
    blank([...amounts, `Tubing: ${exactNumber(p.dropFactor)} drops per mL`, roundingText('gtt', settings)], 'Drip rate', dropsText(p, settings), 'gtt/min', worked.gttLine),
  ];
  // An order that has square brackets of its own would add or move a blank.
  if (items.some((made) => made.text.split('[[').length !== 2 || made.text.split(']]').length !== 2)) {
    return refuse('Its text uses double brackets, so the blank cannot be written.');
  }
  return made('defaulted', 'The rate and the drops per minute each became a fill-in, with answers rounded your way.', items);
}

function measureToTerm(item: MathItem, solution: Record<string, unknown>): MathOutcome {
  const p = item as unknown as SyringeProblem;
  // Hundredths of a mL. The engine calls it `targetV` and the format `target`; the math adapter reads both too.
  const target = solution.targetV ?? solution.target;
  if (typeof target !== 'number' || !Number.isInteger(target) || target <= 0 || target > SYRINGE_MAX) return refuse(BAD_ANSWER);
  return made('defaulted', 'The dose became a card. The syringe drawing is left out.', [{
    ...base(item, { fromMath: { activity: p.activity, feedRight: text(solution.feedRight) } }), kind: 'term',
    front: say(orderCard(p.order, labelCard(p.label), p.alert), `Syringe: ${labelNumber(SYRINGE_MAX / 100)} mL`, 'How many mL do you draw up?'),
    back: `${labelNumber(target / 100)} mL`,
  }]);
}

const KIND_WORDS: Record<MathTarget, string> = { mcq: 'a question', cloze: 'a fill-in', term: 'a card' };
const only = (what: string, can: MathTarget): MathOutcome => refuse(`${what} can only become ${KIND_WORDS[can]}.`);

/** One `math` item as `target`. `settings` is the student's rounding, used for the pump's answers. */
export function convertMath(item: MathItem, target: MathTarget, settings: RoundingSettings = DEFAULT_ROUNDING): MathOutcome {
  const solution = item.solution;
  if (!solution) return refuse(NO_SOLUTION);
  switch (item.activity) {
    case 'quiz': return target === 'mcq' ? quizToMcq(item, solution) : only('A math quiz question', 'mcq');
    case 'is-this-safe': return target === 'mcq' ? safeToMcq(item, solution) : only('An “Is this safe?” question', 'mcq');
    case 'step-builder': return target === 'mcq' ? stepToMcq(item, solution) : only('A step builder question', 'mcq');
    case 'pump': return target === 'cloze' ? pumpToCloze(item, settings) : only('A pump question', 'cloze');
    case 'measure-it': return target === 'term' ? measureToTerm(item, solution) : only('A syringe question', 'term');
    default: return refuse('This kind of math question cannot be converted.');
  }
}

// --- case studies -----------------------------------------------------------------------------------------------------

const MISSING = 'Something it points to is missing from the case.';

/** A drug label as one line of text: everything on it that bears on the order. */
function supplyText(label: DrugLabelData): string {
  const marks = splitMarks(label.marks);
  const strength = label.strengthNote ? `${label.strength} ${label.strengthNote}` : label.strength;
  return [
    `${label.generic} ${label.form}`, strength, label.route, label.contents, ...marks.boxed, ...marks.lines,
    label.exp ? `expires ${label.exp}` : '',
  ].map((part) => part.trim().replace(/\.$/, '')).filter(Boolean).join('; ');
}

function patientText(patient: PatientBand): string {
  return [
    patient.name, `born ${patient.dob}`, `MRN ${patient.mrn}`,
    patient.allergies.length ? `allergies: ${patient.allergies.join(', ')}` : 'no allergies listed',
    patient.room ? `room ${patient.room}` : '',
  ].filter(Boolean).join('; ');
}

function syringeText(spec: SyringeSpec): string {
  return `${spec.longName}, marked every ${labelNumber(spec.step)} ${spec.step === 1 ? spec.unit.replace(/s$/, '') : spec.unit}`;
}

function orderText({ order }: CaseItem): string {
  const site = order.site ? SITE_NAMES[order.site] ?? siteWords(order.site) : '';
  return say(`Order: ${[`${order.drug} ${order.doseText} ${order.route}`, site, order.frequency].filter(Boolean).join(', ')}`, `Due ${order.scheduled}`);
}

type StepAnswers = Record<string, unknown>;

/** The case with its lookups, and each step's answers from `solution{}` (keyed by step id). */
class CaseReader {
  constructor(readonly item: CaseItem) {}

  answers(stepId: string): StepAnswers | undefined {
    const found = this.item.solution && Object.hasOwn(this.item.solution, stepId) ? this.item.solution[stepId] : undefined;
    return typeof found === 'object' && found !== null ? (found as StepAnswers) : undefined;
  }

  label(id: unknown): DrugLabelData | undefined { return this.item.labels.find((label) => label.id === id); }
  patient(id: unknown): PatientBand | undefined { return this.item.patients.find((patient) => patient.id === id); }

  /** The label the dose is taken from: the one the dose step names, or else the right one of the supply step. */
  supply(): DrugLabelData | undefined {
    const dose = this.item.steps.find((step) => step.kind === 'draw-dose' || step.kind === 'count-tablets');
    if (dose) return this.label(dose.label);
    const pick = this.item.steps.find((step) => step.kind === 'pick-supply');
    return pick ? this.label(this.answers(pick.id)?.answer) : undefined;
  }

  /** What this case says about splitting its tablets, if it has any. */
  splitting(): string {
    const count = this.item.steps.find((step) => step.kind === 'count-tablets') as unknown as CountTabletsStep | undefined;
    return count ? splitText(count) : '';
  }
}

function splitText(step: CountTabletsStep): string {
  return step.splittable ? 'The tablet can be split in half.' : say('Do not split this tablet', step.splitRefused);
}

const halvesText = (halves: number): string => `${Math.floor(halves / 2) || ''}${halves % 2 ? '½' : ''}`;

/** The explanations say the answer, so the case adapter keeps them in `solution{}`; the validator also lets a step hold them. */
const explanation = (step: CaseStepData, answers: StepAnswers, field: 'feedRight' | 'feedWrong'): string => text(answers[field] ?? step[field]);

/** One step as a question with choices. */
function stepQuestion(reader: CaseReader, step: CaseStepData, answers: StepAnswers): MathOutcome {
  const { item } = reader;
  const common = base(item, { fromCase: { step: step.id } });
  const feedback = { rationale: explanation(step, answers, 'feedRight'), wrong: explanation(step, answers, 'feedWrong') };
  const order = orderText(item);
  const ask = (reason: string, stem: string, ids: readonly string[], texts: Array<string | undefined>): MathOutcome => {
    if (texts.some((choice) => choice === undefined)) return refuse(MISSING);
    return question('defaulted', reason, common, { stem, texts: texts as string[], right: ids.indexOf(answers.answer as string), ...feedback });
  };

  switch (step.kind) {
    case 'pick-supply': {
      const { options } = step as unknown as PickSupplyStep;
      return ask('The labels were written out as text.', say(order, step.prompt), options, options.map((id) => {
        const label = reader.label(id);
        return label && supplyText(label);
      }));
    }
    case 'pick-syringe': {
      const { options } = step as unknown as PickSyringeStep;
      const supply = reader.supply();
      if (!supply) return refuse('The case does not say which label the dose is drawn from.');
      return ask('The syringe pictures were written out as text.', say(order, `On hand: ${supplyText(supply)}`, step.prompt), options, options.map((id) =>
        Object.hasOwn(SYRINGE_SPECS, id) ? syringeText(SYRINGE_SPECS[id]) : undefined));
    }
    case 'pick-patient': {
      const { options } = step as unknown as PickPatientStep;
      const patient = reader.patient(item.patient);
      if (!patient) return refuse(MISSING);
      return ask('The wristbands were written out as text.', say(`Chart: ${patientText(patient)}`, order, step.prompt), options, options.map((id) => {
        const band = reader.patient(id);
        return band && patientText(band);
      }));
    }
    case 'pick-time': {
      const { clocks } = step as unknown as PickTimeStep;
      const right = clocks.find((clock) => clock.id === answers.answer);
      // A dial shows no AM or PM, so in words it cannot be told from any other clock with the same reading.
      const reading = (clock: (typeof clocks)[number]) => format12(clock).split(' ')[0];
      if (right && clocks.some((clock) => clock !== right && reading(clock) === reading(right) && (clock.face !== 'digital' || right.face !== 'digital'))) {
        return refuse('Two of its clocks read the same once they are written as text.');
      }
      return ask('The clock faces were written out as text.', say(order, step.prompt), clocks.map((clock) => clock.id), clocks.map(clockName));
    }
    case 'pick-choice': {
      const { options } = step as unknown as PickChoiceStep;
      const patient = reader.patient(item.patient);
      if (!patient) return refuse(MISSING);
      // The step can ask about any part of the chart or the prepared dose, so all of it is written out.
      const supply = reader.supply();
      const stem = say(
        `Chart: ${patientText(patient)}`, order, `Indication: ${item.order.indication}`, `Prescriber: ${item.order.prescriber}`,
        `Time now: ${item.now}`, supply ? `On hand: ${supplyText(supply)}` : '', reader.splitting(), step.prompt,
      );
      return ask('The chart was written out as text.', stem, options.map((option) => option.id), options.map((option) => option.text));
    }
    default: return only('This step', 'term');
  }
}

/** One step as a card. */
function stepCard(reader: CaseReader, step: CaseStepData, answers: StepAnswers): MathOutcome {
  const { item } = reader;
  const card = (reason: string, front: string, back: string): MathOutcome => made('defaulted', reason, [{
    ...base(item, { fromCase: { step: step.id, feedRight: explanation(step, answers, 'feedRight') } }), kind: 'term', front, back,
  }]);
  if (step.kind !== 'draw-dose' && step.kind !== 'count-tablets') return only('This step', 'mcq');
  const label = reader.label(step.label);
  if (!label) return refuse(MISSING);
  const givens = [orderText(item), `On hand: ${supplyText(label)}`];

  if (step.kind === 'draw-dose') {
    const { syringe } = step as unknown as DrawDoseStep;
    const spec = Object.hasOwn(SYRINGE_SPECS, syringe) ? SYRINGE_SPECS[syringe] : undefined;
    if (!spec) return refuse(MISSING);
    const { target } = answers;
    if (typeof target !== 'number' || !measures(spec, target)) return refuse(BAD_ANSWER);
    return card('The dose became a card. The syringe picture is left out.',
      say(...givens, `Syringe: ${syringeText(spec)}`, step.prompt, `How many ${spec.unit} do you draw up?`),
      `${labelNumber(target)} ${spec.unit}`);
  }

  const count = step as unknown as CountTabletsStep;
  const unit = label.per.unit;
  if (unit === 'mL') return refuse('Its label is not for tablets or capsules.');
  const { targetHalves } = answers;
  let back: string;
  if (targetHalves === null) back = count.holdText.trim();
  else if (typeof targetHalves !== 'number' || !Number.isInteger(targetHalves) || targetHalves <= 0) return refuse(BAD_ANSWER);
  else if (targetHalves % 2 && !count.splittable) return refuse(BAD_ANSWER);
  else back = `${halvesText(targetHalves)} ${unit}${targetHalves > 2 ? 's' : ''}`;
  if (!back) return refuse(BAD_ANSWER);
  return card('The dose became a card. The tablet picture is left out.',
    say(...givens, splitText(count), step.prompt, `How many ${unit}s do you give?`, count.holdText.trim() ? `The other choice is: ${count.holdText.trim()}` : ''),
    back);
}

function convertStep(reader: CaseReader, step: CaseStepData, target: MathTarget): MathOutcome {
  if (step.kind === 'pick-site') return refuse('This step needs the body figure, which has no text form.');
  if (step.kind === 'check-label') return refuse('This step needs the drug label picture, which has no text form.');
  if (target === 'cloze') return refuse('A case study step cannot become a fill-in.');
  const answers = reader.answers(step.id);
  if (!answers) return refuse('The answer to this step is not in this set.');
  return target === 'mcq' ? stepQuestion(reader, step, answers) : stepCard(reader, step, answers);
}

/**
 * One `case` item as `target`: one new item for each step that can become it. `steps` reports every step. The case as a
 * whole is defaulted when at least one step was made; otherwise it is tooLong when a step was too long, or refused.
 */
export function convertCase(item: CaseItem, target: MathTarget): MathOutcome {
  if (!item.solution) return { ...refuse(NO_SOLUTION), steps: item.steps.map((step) => ({ stepId: step.id, list: 'refused', reason: NO_SOLUTION })) };
  const reader = new CaseReader(item);
  const items: MathDraft[] = [];
  const steps: StepReport[] = [];
  const left: string[] = [];
  for (const step of item.steps) {
    const outcome = convertStep(reader, step, target);
    steps.push({ stepId: step.id, list: outcome.list, reason: outcome.reason, ...(outcome.list === 'tooLong' ? { limit: outcome.limit } : {}) });
    if (outcome.list === 'converted' || outcome.list === 'defaulted') items.push(...outcome.items);
    else left.push(`${text(step.title) || step.prompt}: ${outcome.reason}`);
  }
  const leftOut = left.length ? `Left out: ${say(...left)}` : '';
  if (items.length) {
    const count = steps.length - left.length;
    const words = target === 'mcq' ? ['a question', 'questions'] : ['a card', 'cards'];
    return { list: 'defaulted', reason: say(`${count} of ${steps.length} steps became ${count === 1 ? words[0] : words[1]}`, leftOut), items, steps };
  }
  const long = steps.find((step) => step.list === 'tooLong');
  if (long) return { list: 'tooLong', reason: leftOut, limit: long.limit!, steps };
  return { ...refuse(leftOut || 'It has no steps.'), steps };
}
