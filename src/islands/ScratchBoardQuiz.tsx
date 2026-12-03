/** Multiple-choice quiz with cross-outs. Keys: 1 to 4 pick, Shift + 1 to 4 cross out, Enter submits. */
import { useEffect, useState } from 'react';
import { applyAction, giveUpChoice, pickChoice, startChoices, strikeChoice, submitChoice, typingTarget, verdict, type ChoiceState } from '../lib/math-board/choices';
import { readScript } from '../lib/math-board/speech';
import { buildSeed } from '../lib/math-board/seed';
import type { QuizProblem } from '../lib/math-board/problems';
import ScratchBoard from './ScratchBoard';
import { useChoiceShortcuts } from './QuestionParts';
import ChoiceList from './ScratchBoardChoices';
import { Art, Feedback, OrderCard, Rich } from './ScratchBoardParts';
import { useRounding } from './mathrounding';
import type { ActivityProps } from './mathnav';
import { useRecordChoice } from './mathadaptive';

/** Digits and Enter act only while focus is inside the question (`[data-question-scope]`), never from a board tool. */
export function useChoiceKeys(count: number, setState: (fn: (s: ChoiceState) => ChoiceState) => void) {
  useChoiceShortcuts(count, true, ({ kind, index }) => setState((s) => applyAction(s, { kind: kind === 'cross' ? 'strike' : 'pick', index })));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.key !== 'Enter') return;
      const t = e.target as HTMLElement | null;
      if (!t?.closest('[data-question-scope]') || typingTarget(t)) return;
      // Enter on a button or link presses that button; Enter anywhere else in the question (or on a choice) submits.
      if (t.closest('a, button') && !t.closest('[data-testid^="choice-"]')) return;
      e.preventDefault();
      setState((s) => applyAction(s, { kind: 'submit' }));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [setState]);
}

// Each module has one sample quiz item for now, so after submitting the button starts the same item again and says so
// ("try again"), instead of promising a next question that is the same one. With more items it would move on.
export default function ScratchBoardQuiz({ problem: p, nav }: ActivityProps<QuizProblem>) {
  const rounding = useRounding();
  const [s, setS] = useState<ChoiceState>(() => startChoices(p.crossed));
  useChoiceKeys(p.choices.length, setS);
  useRecordChoice(nav, 'quiz', p.id, s, p.rightIndex, p.choices.length);
  const v = verdict(s, p.rightIndex);
  const speech = readScript({ text: p.order.map((r) => `${r.k}: ${r.v}`).join('. '), choices: p.choices });
  const submitted = s.submitted;

  return (
    <ScratchBoard
      activity="quiz"
      {...nav}
      kicker={p.kicker}
      progress={p.progress}
      speech={speech}
      seed={buildSeed('quiz', p.scratch)}
      rounding={rounding}
      primary={submitted ? { label: 'Try again', icon: 'arrow', onClick: () => setS(startChoices(p.crossed)) } : { label: 'submit my answer (enter)', icon: 'check', onClick: () => setS((c) => submitChoice(c)) }}
    >
      <OrderCard rows={p.order} side={<div className="mb-tabside"><Art name="tablet" h={52} /><span className="mb-mono mb-tabnote">{p.art.note}</span></div>} />
      <div className="mb-mt-16">
        <ChoiceList choices={p.choices} state={s} rightIndex={p.rightIndex} onPick={(i) => setS((c) => pickChoice(c, i))} onStrike={(i) => setS((c) => strikeChoice(c, i))} label="Answer choices" />
      </div>
      {submitted ? null : (
        <div className="mb-mt-8">
          <button type="button" className="mb-dontknow" onClick={() => setS((c) => giveUpChoice(c))}>Don't know?</button>
        </div>
      )}
      {v === 'right' ? <div className="mb-mt-12"><Feedback tone="good" testId="quiz-feedback"><Rich text={p.feedRight} /></Feedback></div> : null}
      {v === 'wrong' ? <div className="mb-mt-12"><Feedback tone="bad" testId="quiz-feedback"><Rich text={p.feedWrong} /></Feedback></div> : null}
    </ScratchBoard>
  );
}
