/** The one island on /learn/math/<module>/practice/<activity>: picks the question body for the activity. */
import { useEffect, useState } from 'react';
import type { ActivityId, Problem, PumpProblem, QuizProblem, SafeProblem, StepProblem, SyringeProblem } from '../lib/math-board/problems';
import type { ActivityNav } from './mathnav';
import ScratchBoardStep from './ScratchBoardStep';
import ScratchBoardSyringe from './ScratchBoardSyringe';
import ScratchBoardPump from './ScratchBoardPump';
import ScratchBoardSafe from './ScratchBoardSafe';
import ScratchBoardQuiz from './ScratchBoardQuiz';

export interface PracticeProps {
  activity: ActivityId;
  problem: Problem;
  nav: ActivityNav;
}

export default function ScratchBoardPractice({ activity, problem, nav }: PracticeProps) {
  // `?worked=1` opens the page the way the approved rendering shows it. Read after the page opens, so the HTML is the same for everyone.
  const [worked, setWorked] = useState(false);
  const [wide, setWide] = useState(true);
  useEffect(() => {
    setWorked(new URLSearchParams(window.location.search).get('worked') === '1');
    setWide(window.innerWidth >= 960); // the rendering shows the calculator out on the desktop board only
  }, []);
  const key = worked ? 'worked' : 'fresh';
  switch (activity) {
    case 'step-builder': return <ScratchBoardStep key={key} problem={problem as StepProblem} nav={nav} worked={worked} wide={wide} />;
    case 'measure-it': return <ScratchBoardSyringe key={key} problem={problem as SyringeProblem} nav={nav} worked={worked} wide={wide} />;
    case 'pump': return <ScratchBoardPump key={key} problem={problem as PumpProblem} nav={nav} worked={worked} wide={wide} />;
    case 'is-this-safe': return <ScratchBoardSafe key={key} problem={problem as SafeProblem} nav={nav} worked={worked} wide={wide} />;
    case 'quiz': return <ScratchBoardQuiz key={key} problem={problem as QuizProblem} nav={nav} worked={worked} wide={wide} />;
  }
}
