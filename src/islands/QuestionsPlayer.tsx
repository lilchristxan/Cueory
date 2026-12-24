import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  canCheck, choiceMarks, currentQuestion, currentResult, MARKS, next, pick, recordResult,
  retryMissed, startQuestions, summary, type Checker, type ChoiceId, type Question,
} from './questions';
import QuestionShell, { boardCard } from './question-shell/QuestionShell';
import { CrossOutButton, IconButton, QuestionActions, useChoiceShortcuts } from './QuestionParts';
import { NO_CROSS_OUTS, clearCrossOut, toggleCrossOut, pickShortcut, type CrossedOut } from './crossout';
import { questionSpeech } from './question-shell/questionSpeech';
import { answerErrorMessage, remoteChecker, type RemoteQuestions } from './questionsremote';
import { getSupabase } from './supabaseclient';
import {
  createStudyRecorder, questionEvents, type QuestionEvents, type StudyEventClient, type StudyRecorder,
} from './studyrecorder';

/** `onCurrent` hears the id of the question on screen (undefined once the set is finished), e.g. for the flag form. */
type OnCurrent = (questionId: string | undefined) => void;
/** `onFinish` hears, once, whether each question was answered right when the set is finished (the unit pre-test uses it). */
type OnFinish = (correct: Record<string, boolean>) => void;
type Props = { questions: Question[]; onCurrent?: OnCurrent; onFinish?: OnFinish; hideRetry?: boolean; surface?: 'questions' | 'unit-pretest' } & (
  { check: Checker; remote?: undefined } |
  { remote: RemoteQuestions; check?: never }
);
interface SessionProps {
  questions: Question[]; check: Checker; events?: QuestionEvents | undefined; onCurrent?: OnCurrent | undefined;
  onFinish?: OnFinish | undefined; hideRetry?: boolean | undefined;
  surface?: 'questions' | 'unit-pretest';
}
const button = 'min-h-11 rounded-pill bg-button px-5 py-2.5 text-on-button hover:bg-button-hover';

/** A new set gets a fresh session, including when props change while a check is pending. */
export default function QuestionsPlayer(props: Props) {
  if (props.remote !== undefined) return <RemotePlayer questions={props.questions} remote={props.remote} onCurrent={props.onCurrent} onFinish={props.onFinish} hideRetry={props.hideRetry} surface={props.surface} />;
  return <Session key={JSON.stringify(props.questions)} questions={props.questions} check={props.check} onCurrent={props.onCurrent} onFinish={props.onFinish} hideRetry={props.hideRetry} surface={props.surface} />;
}

/** Keep remote stable for a session; replace it on account or transport changes to discard prior feedback. */
function RemotePlayer({ questions, remote, onCurrent, onFinish, hideRetry, surface }: { questions: Question[]; remote: RemoteQuestions; onCurrent?: OnCurrent; onFinish?: OnFinish | undefined; hideRetry?: boolean | undefined; surface?: 'questions' | 'unit-pretest' }) {
  const [source, setSource] = useState({ remote, revision: 0 });
  if (source.remote !== remote) setSource({ remote, revision: source.revision + 1 });
  const contentKey = JSON.stringify([questions, remote.versions]);
  const prepared = useMemo(() => {
    if (remote.signedIn !== true) return undefined;
    try { return remoteChecker(questions, remote); }
    catch { return undefined; }
  }, [contentKey, remote, remote.signedIn]);
  const recorder = useStudyRecorder(remote);
  const events = useMemo(() => recorder && prepared ? questionEvents(recorder, remote.versions) : undefined,
    [recorder, prepared, contentKey]);
  if (remote.signedIn !== true) {
    return <p>A free account is needed for real questions. <a className="underline underline-offset-4" href="/signin">Sign in</a></p>;
  }
  if (!prepared) return <p role="alert">These questions did not load correctly. Please reload the page.</p>;
  return <Session key={`${source.revision}:${contentKey}`} questions={questions} check={prepared} events={events} onCurrent={onCurrent} onFinish={onFinish} hideRetry={hideRetry} surface={surface} />;
}

/** Task 147: study events go through the page's one Supabase client. Accounts off means it is null: nothing is sent. */
const defaultStudyRecorder = () =>
  createStudyRecorder({ getClient: getSupabase as unknown as () => Promise<StudyEventClient | null> });

/**
 * One recorder for each signed-in remote. Closing the player sends what is waiting; signing out drops it unsent.
 * The layout effect runs before the previous recorder's cleanup in the same commit, so the cleanup sees the new value.
 */
function useStudyRecorder(remote: RemoteQuestions): StudyRecorder | undefined {
  const signedIn = remote.signedIn === true;
  const [recorder, setRecorder] = useState<StudyRecorder>();
  const stillSignedIn = useRef(signedIn);
  useLayoutEffect(() => { stillSignedIn.current = signedIn; });
  useEffect(() => {
    if (!signedIn) return;
    const made = (remote.studyEvents ?? defaultStudyRecorder)();
    setRecorder(made);
    return () => {
      if (stillSignedIn.current) made.close();
      else made.signOut();
      setRecorder(current => current === made ? undefined : current);
    };
  }, [remote, signedIn]);
  return signedIn ? recorder : undefined;
}

function Session({ questions, check, events, onCurrent, onFinish, hideRetry, surface = 'questions' }: SessionProps) {
  const [state, setState] = useState(() => startQuestions(questions));
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState('');
  const [focusStep, setFocusStep] = useState(0);
  const request = useRef(0);
  const inFlight = useRef(false);
  const stem = useRef<HTMLSpanElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const id = useId();
  const [crossed, setCrossed] = useState<CrossedOut>(NO_CROSS_OUTS);
  const question = currentQuestion(state);
  const answer = currentResult(state);
  const marks = answer ? choiceMarks(answer.picked, answer.key) : undefined;
  // A question is "shown" from when it appears unchecked until it is checked; a retry round shows it again.
  const shownId = question && !answer ? question.id : undefined;
  const shownKey = shownId === undefined ? '' : `${state.index}:${shownId}`;

  // Ignore late replies from a removed player or a replaced checker. A second click cannot send a second request.
  useEffect(() => {
    request.current++;
    inFlight.current = false;
    setWaiting(false);
    setError('');
    return () => { request.current++; };
  }, [check]);
  // Visible time for study events (Task 147). Only the real-questions player passes events.
  useEffect(() => {
    if (!events || shownId === undefined) return;
    events.shown(shownId);
    return () => events.left();
  }, [events, shownKey]);
  const currentId = question?.id;
  // A new question (or a retry round) never inherits the last one's strike-outs.
  useEffect(() => { setCrossed(NO_CROSS_OUTS); }, [currentId, state.index]);
  useEffect(() => { onCurrent?.(currentId); }, [currentId, onCurrent]);
  const finishHeard = useRef(false);
  useEffect(() => {
    if (!state.finished || finishHeard.current || !onFinish) return;
    finishHeard.current = true;
    onFinish(Object.fromEntries(Object.entries(state.results).map(([id, result]) => [id, result.correct])));
  }, [state.finished, state.results, onFinish]);
  // Start reading above the choice marks and rationales; the live region announces the verdict.
  useEffect(() => { if (answer) stem.current?.focus(); }, [answer]);
  useEffect(() => {
    if (state.finished) end.current?.focus();
    else if (focusStep > 0) stem.current?.focus();
  }, [state.finished, focusStep]);

  const submit = async () => {
    if (!question || !canCheck(state) || inFlight.current) return;
    const token = ++request.current;
    inFlight.current = true;
    setWaiting(true);
    setError('');
    try {
      const checked = await check(question.id, [...state.picked]);
      if (token !== request.current) return;
      // Validate before updating state so a malformed response follows the same retry path as a rejected promise.
      const checkedState = recordResult(state, checked);
      // Only the fact that it was checked and the time it was on screen: never the picks or whether they were right.
      if (checkedState !== state) events?.answered();
      setState(checkedState);
    } catch (error) {
      if (token === request.current) setError(answerErrorMessage(error));
    } finally {
      if (token === request.current) {
        inFlight.current = false;
        setWaiting(false);
      }
    }
  };
  const pickChoice = (choiceId: ChoiceId) => {
    setState((previous) => pick(previous, choiceId));
    setCrossed((previous) => clearCrossOut(previous, choiceId));
    setError('');
  };
  const crossChoice = (choiceId: ChoiceId) => {
    if (state.picked.includes(choiceId)) return;
    setCrossed((previous) => toggleCrossOut(previous, choiceId));
  };
  useChoiceShortcuts(question?.choices.length ?? 0, !!question && !answer && !waiting, ({ kind, index }) => {
    const choice = question?.choices[index];
    if (!choice) return;
    if (kind === 'pick') pickChoice(choice.id);
    else crossChoice(choice.id);
  });
  const advance = () => { setState(next(state)); setError(''); setFocusStep((step) => step + 1); };
  const message = error || (answer ? answer.correct ? 'Right.' : 'Not quite.' : '');

  return (
    <QuestionShell layout="page" surface={surface} questionKey={`${focusStep}:${state.index}:${question?.id ?? 'finished'}`}>
    <div className={`text-ink ${boardCard}`} data-question-scope data-testid="question-surface" data-note-busy={question && !answer ? '' : undefined}>
      {question && (
        <>
          <p className="text-sm text-ink-soft">Question {state.index + 1} of {state.questions.length}</p>
          <fieldset className="mt-4 min-w-0" disabled={waiting || !!answer} aria-describedby={question.type === 'sata' ? `${id}-instruction` : undefined}>
            <legend className="w-full text-lg font-medium">
              <span ref={stem} tabIndex={-1}>{question.stem}</span>
            </legend>
            {question.type === 'sata' && <p id={`${id}-instruction`} className="mt-2 text-sm text-ink-soft">Select all that apply</p>}
            <div className="mt-4 flex flex-col gap-3">
              {question.choices.map((choice, index) => {
                const mark = marks?.[choice.id];
                const words = mark ? MARKS[mark] : undefined;
                const struck = crossed.has(choice.id);
                const picked = state.picked.includes(choice.id);
                return (
                  <div key={choice.id}>
                    <div className="flex items-start gap-2">
                      {/* The native radio or checkbox is 26 px, giving 2 px of headroom over the strict 24 px target; the
                          whole label is a 44 px tap area. */}
                      <label className={`${struck ? 'choice-crossed ' : ''}flex min-h-(--tap-min) min-w-0 flex-1 cursor-pointer items-start gap-3 rounded-md border border-control px-4 py-3`}>
                        <input className="size-6.5 shrink-0" type={question.type === 'single' ? 'radio' : 'checkbox'} name={`${id}-answer`}
                          value={choice.id} checked={picked} aria-keyshortcuts={pickShortcut(index)}
                          onChange={() => pickChoice(choice.id)} />
                        <span className="choice-text min-w-0 break-words">{choice.text}</span>
                        {struck && <span className="sr-only"> (crossed out)</span>}
                      </label>
                      {!answer && <CrossOutButton index={index} crossed={struck}
                        disabled={picked || waiting} onToggle={() => crossChoice(choice.id)} />}
                    </div>
                    {words?.words && <p className="mt-2 text-sm"><span aria-hidden="true">{words.symbol} </span>{words.words}</p>}
                    {answer && <p className="mt-2 text-sm text-ink-soft">{answer.rationales[choice.id] ?? 'No rationale was returned for this choice.'}</p>}
                  </div>
                );
              })}
            </div>
          </fieldset>
          {answer && <p className="mt-6 text-lg font-medium">{answer.correct ? 'Right.' : 'Not quite.'}</p>}
          <QuestionActions speech={questionSpeech(question.stem, question.choices.map((choice) => choice.text))}>
            {!answer && <IconButton primary icon="check" label={waiting ? 'Checking…' : 'Check'} disabled={!canCheck(state)} ariaDisabled={waiting} onClick={() => void submit()} />}
            {answer && <IconButton primary icon="next" label="Next question" onClick={advance} />}
          </QuestionActions>
          {error && <p className="mt-4">{error}</p>}
        </>
      )}
      {state.finished && (
        <div ref={end} tabIndex={-1}>
          <p className="text-lg font-medium">{summary(state)}</p>
          <QuestionActions speech="">
            {!hideRetry && Object.values(state.results).some((item) => !item.correct) && (
              <button type="button" className={button} onClick={() => {
                setState(retryMissed(state)); setError(''); setFocusStep((step) => step + 1);
              }}>Try the missed ones again</button>
            )}
          </QuestionActions>
        </div>
      )}
      <p className="sr-only" aria-live="polite" aria-atomic="true">{message}</p>
    </div>
    </QuestionShell>
  );
}
