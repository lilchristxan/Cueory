/**
 * The island on /learn/math/pretest. One question at a time, drawn from the practice items that already exist
 * (src/math/pretest.ts decides which: up to 20 per module), shown on the same question boards as practice, with the order
 * on a chart and the drug label (src/islands/PretestOrder.tsx). An answer, or a skip, moves on at
 * once and shows no explanation; the answers are saved together at the end to the on-device adaptive record, and the
 * results screen follows. Leaving partway saves nothing and the next visit starts over.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Problem, PumpProblem, QuizProblem, SafeProblem, StepProblem } from '../lib/math-board/problems';
import { MATH_HOME } from '../math/adaptive';
import { OWN_DONT_KNOW, pretestKicker, pretestEvents, savePretest, type PretestAnswer, type PretestQuestion, type PretestUnit } from '../math/pretest';
import { readAdaptive, type AdaptiveRecord } from '../scripts/adaptivestore';
import { browserStorage } from '../scripts/storage';
import '../styles/math-pretest.css';
import type { ActivityNav } from './mathnav';
import MathPretestResults from './MathPretestResults';
import ScratchBoardPump from './ScratchBoardPump';
import ScratchBoardQuiz from './ScratchBoardQuiz';
import ScratchBoardSafe from './ScratchBoardSafe';
import ScratchBoardStep from './ScratchBoardStep';

export interface PretestProps {
  units: PretestUnit[];
  questions: PretestQuestion[];
  /** The existing sample items the questions use, by item id. */
  problems: Readonly<Record<string, Problem>>;
  flagHref: string;
}

export default function MathPretest({ units, questions, problems, flagHref }: PretestProps) {
  const [index, setIndex] = useState(0);
  const [finished, setFinished] = useState<{ record: AdaptiveRecord; saved: boolean } | null>(null);
  const [wide, setWide] = useState(true);
  const current = useRef(0);
  const answers = useRef<PretestAnswer[]>([]);
  useEffect(() => { setWide(window.innerWidth >= 960); }, []);

  const give = useCallback((correct: boolean, options?: number) => {
    const at = current.current;
    // One answer per question: a second call for the same question (a double tap, a re-render) is ignored.
    if (answers.current.length !== at || !questions[at]) return;
    answers.current.push({ question: questions[at]!, correct, ...(options ? { options } : {}) });
    if (at + 1 < questions.length) {
      current.current = at + 1;
      setIndex(at + 1);
      return;
    }
    const storage = browserStorage();
    setFinished(savePretest(storage, readAdaptive(storage), pretestEvents(answers.current)));
  }, [questions]);
  const record = useCallback((_activity: string, _item: string, correct: boolean, options?: number) => give(correct, options), [give]);

  if (finished) return <MathPretestResults units={units} record={finished.record} saved={finished.saved} />;
  const question = questions[index];
  const base = question ? problems[question.item] : undefined;
  if (!question || !base) return <p className="p-6">There are no pre-test questions yet. <a href={MATH_HOME}>Back to course</a></p>;

  const unit = units[question.unit]!;
  // The board's own progress and module wording are replaced: the pre-test counts its own questions. A shared sample item names no unit; a real item names its unit.
  const problem = { ...base, kicker: pretestKicker(question.item, unit.name), progress: undefined, trail: undefined } as Problem;
  const nav: ActivityNav = {
    module: question.module,
    crumbs: ['nursing math', 'pre-test'],
    backHref: MATH_HOME,
    closeHref: MATH_HOME,
    homeHref: MATH_HOME,
    flagHref,
    record,
    pretest: { count: `Question ${index + 1} of ${questions.length}`, onSkip: () => give(false), showSkip: !OWN_DONT_KNOW.includes(question.activity), focus: index > 0 },
  };
  const key = `${index}:${question.activity}`;
  return (
    <>
      <h1 className="sr-only">Med math pre-test</h1>
      {question.activity === 'step-builder' && <ScratchBoardStep key={key} problem={problem as StepProblem} nav={nav} worked={false} wide={wide} />}
      {question.activity === 'pump' && <ScratchBoardPump key={key} problem={problem as PumpProblem} nav={nav} worked={false} wide={wide} />}
      {question.activity === 'is-this-safe' && <ScratchBoardSafe key={key} problem={problem as SafeProblem} nav={nav} worked={false} wide={wide} />}
      {question.activity === 'quiz' && <ScratchBoardQuiz key={key} problem={problem as QuizProblem} nav={nav} worked={false} wide={wide} />}
    </>
  );
}
