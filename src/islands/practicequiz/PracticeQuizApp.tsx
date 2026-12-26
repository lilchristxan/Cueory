import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { saveCsv } from '../studyset/saveCsv';
import { useAnnounce } from '../studyset/useAnnounce';
import { useStudySetDialog } from '../studyset/useStudySetDialog';
import { getSupabase } from '../supabaseclient';
import { hasOwnApostrophe } from '../../study-set/older/cells';
import { Builder, type FocusRequest } from './Builder';
import { quizToCsv } from './csv';
import { Dialog } from './Dialog';
import { Icon } from './icons';
import { MoreMenu } from './MoreMenu';
import { PrintSheet, defaultPrintOptions, type PrintOptions } from './PrintSheet';
import { blankQuiz, isBlankQuestion, isEmptyQuiz, LIMITS, mergeImported, ready, shuffled, type Problem, type Quiz } from './quiz';
import { quizStore } from './quizstore';
import { Taker } from './Taker';
import { useStudyAs } from '../study-as/useStudyAs';

interface Props {
  /** Where the Sign in to save link goes. */
  signInHref: string;
  /** Staging, previews and test builds only: ?preview=1 shows the signed-in bar without an account, for checking it. */
  previewAllowed: boolean;
}

type Access = 'signedOut' | 'signedIn';
type View = 'build' | 'take';
type DialogName = 'print' | 'shortcuts' | null;

/** The cueory emblem at the top middle (the same brand v1.0 files and .logo classes as Wordmark.astro; never retyped). */
function Logo() {
  const widths = [96, 192, 384];
  const set = (mode: 'light' | 'dark') => widths.map((w) => `/brand/v1/emblem-${mode}-${w}.png ${w}w`).join(', ');
  return (
    <a className="pq-logo" href="/" aria-label="cueory home" data-variant="emblem">
      <span className="logo">
        {(['light', 'dark'] as const).map((mode) => (
          <img
            key={mode}
            className={mode === 'light' ? 'logo-day' : 'logo-evening'}
            src={`/brand/v1/emblem-${mode}-192.png`}
            srcSet={set(mode)}
            sizes="2.25rem"
            width={384}
            height={428}
            alt=""
            aria-hidden="true"
            loading="eager"
            data-image-priority="header"
            decoding="async"
            draggable={false}
          />
        ))}
      </span>
    </a>
  );
}

function usePhone(): boolean {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    // The phone breakpoint is the shared token, so the CSS and this hook can never drift apart.
    const breakpoint = getComputedStyle(document.documentElement).getPropertyValue('--breakpoint-mathphone').trim();
    if (!breakpoint) return;
    const query = window.matchMedia(`(width < ${breakpoint})`);
    const sync = () => setPhone(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);
  return phone;
}

const slug = (title: string) => title.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'practice-quiz';

const SHORTCUTS: [string, string][] = [
  ['Alt + Up or Down', 'Move the question you are in'],
  ['Enter in the last choice', 'Add a choice'],
  ['1 to 9', 'Choose an answer'],
  ['Enter', 'Check, then next question'],
];

export default function PracticeQuizApp({ signInHref, previewAllowed }: Props) {
  const phone = usePhone();
  const [access, setAccess] = useState<Access>('signedOut');
  const [quiz, setQuizState] = useState<Quiz>(blankQuiz);
  const [view, setView] = useState<View>('build');
  const [done, setDone] = useState(false);
  const [round, setRound] = useState(0);
  const [dialog, setDialog] = useState<DialogName>(null);
  const [menu, setMenu] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [problemCount, setProblemCount] = useState(0);
  const problemBox = useRef<HTMLParagraphElement>(null);
  const quizWasEmpty = useRef(false);
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
  const [options, setOptions] = useState<PrintOptions>(defaultPrintOptions);
  const [printOrder, setPrintOrder] = useState<string[] | null>(null);
  const [live, setLive] = useAnnounce();
  const moreButton = useRef<HTMLButtonElement>(null);
  const studyAs = useStudyAs(phone, moreButton, view === 'build', () => ({ tool: 'quiz', quiz }));
  const printFromMenu = useRef(false);
  const moreReturn = { get current() { return printFromMenu.current ? moreButton.current : null; } };
  const importButton = useRef<HTMLButtonElement>(null);
  const keysButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let alive = true;
    if (previewAllowed && new URLSearchParams(window.location.search).get('preview') === '1') {
      setAccess('signedIn');
      return;
    }
    getSupabase()
      .then(async (client) => (client ? Boolean((await client.auth.getSession()).data.session) : false))
      .catch(() => false)
      .then((signedIn) => {
        if (alive && signedIn) setAccess('signedIn');
      });
    return () => {
      alive = false;
    };
  }, [previewAllowed]);

  // Nothing is kept, so closing the tab with a quiz in it asks first.
  useEffect(() => {
    if (quizStore.persists) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (isEmptyQuiz(quiz)) return;
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [quiz]);

  useEffect(() => {
    // A question that needs work gets focus and is scrolled to by the builder; only an empty quiz is brought to the message.
    if (problem && quizWasEmpty.current) problemBox.current?.scrollIntoView({ block: 'nearest' });
  }, [problem, problemCount]);

  const setQuiz = useCallback((update: (quiz: Quiz) => Quiz) => {
    setQuizState(update);
    setProblem(null);
  }, []);

  const importQuestions = (added: Quiz) => {
    const merged = mergeImported(quiz, added.questions);
    setQuiz(() => (quiz.title.trim() ? merged.quiz : { ...merged.quiz, title: added.title }));
    const { left } = merged;
    const noun = (count: number) => (count === 1 ? 'question' : 'questions');
    setLive(
      `${merged.added.length} ${noun(merged.added.length)} imported.` +
        (left > 0 ? ` ${left} ${noun(left)} not imported: a quiz holds up to ${LIMITS.questions} questions.` : ''),
    );
  };

  const importer = useStudySetDialog('quiz', { current: quiz, onImport: importQuestions, returnFocus: moreButton }, view === 'build');

  const used = useMemo(() => ready(quiz), [quiz]);
  const sheetQuiz = useMemo(() => {
    if (!printOrder) return used.quiz;
    const byId = new Map(used.quiz.questions.map((question) => [question.id, question]));
    const ordered = printOrder.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
    return ordered.length === used.quiz.questions.length ? { ...used.quiz, questions: ordered } : used.quiz;
  }, [used, printOrder]);

  /** Stops with a message when the quiz cannot be used yet. Returns true when it can. */
  const check = (): boolean => {
    const first = used.problems[0];
    quizWasEmpty.current = !first;
    if (first) {
      setProblem(first);
      setProblemCount((n) => n + 1);
      setView('build');
      const question = quiz.questions[first.question]!;
      setFocusRequest({ questionId: question.id, field: first.field });
      return false;
    }
    if (used.quiz.questions.length === 0) {
      setProblem({ question: 0, field: 'text', message: 'Add a question first.' });
      setProblemCount((n) => n + 1);
      setView('build');
      const first = quiz.questions[0];
      if (first) setFocusRequest({ questionId: first.id, field: 'text' });
      return false;
    }
    return true;
  };

  /** Back to the builder from taking the quiz: focus follows into the first question, not back to the page. */
  const edit = () => {
    setView('build');
    const first = quiz.questions[0];
    if (first) setFocusRequest({ questionId: first.id, field: 'text' });
  };

  const take = () => {
    if (!check()) return;
    setRound((value) => value + 1);
    setDone(false);
    setView('take');
  };

  const exportCsv = async () => {
    setMenu(false);
    if (!check()) return;
    // This file has no place for a picture or a one-answer select-all question, so the dialog says so first.
    if (used.quiz.questions.some((question) => question.image !== '' || question.answerType)) {
      moreButton.current?.focus();
      importer.open({ tab: 'export' });
      return;
    }
    // `quizToCsv` guards its own cells, and only misses an apostrophe that is part of the text.
    const marked = used.quiz.questions.some(({ text, explanation, choices }) => [text, explanation, ...choices.map((choice) => choice.text)].some(hasOwnApostrophe));
    await saveCsv(`${slug(quiz.title)}.csv`, () => (marked ? importer.older() : quizToCsv(used.quiz)));
    // The CSV menu item closes with the menu, so focus goes back to the button that opened it.
    moreButton.current?.focus();
  };

  const openPrint = () => {
    setMenu(false);
    if (!check()) return;
    printFromMenu.current = true;
    setDialog('print');
  };

  const openStudyAs = () => {
    setMenu(false);
    moreButton.current?.focus();
    studyAs.open();
  };

  const print = () => {
    flushSync(() => {
      setPrintOrder(options.shuffle ? shuffled(used.quiz.questions.map((question) => question.id)) : null);
      setDialog(null);
    });
    window.print();
  };

  const requestFocused = useCallback(() => setFocusRequest(null), []);
  const onPhase = useCallback((value: boolean) => setDone(value), []);

  const saveButtons = (
    <>
      {access === 'signedIn' ? (
        <>
          <button type="button" className="pq-button pq-button-quiet" disabled onClick={() => void quizStore.save(quiz)}>Save</button>
          <button type="button" className="pq-button pq-button-primary" onClick={take}>Save and practice</button>
        </>
      ) : (
        <>
          <button type="button" className="pq-button pq-button-quiet" onClick={take}>Take quiz</button>
          <a className="pq-button pq-button-primary" href={signInHref}>Sign in to save</a>
        </>
      )}
    </>
  );

  const menuItems = [
    { id: 'csv', label: 'CSV', icon: <Icon name="download" />, onSelect: () => void exportCsv() },
    { id: 'print', label: 'Print', icon: <Icon name="print" />, onSelect: openPrint, separatorBefore: true },
    ...(quiz.questions.every(isBlankQuestion) ? [] : [{ id: 'study-as', label: 'Study this set as…', icon: <Icon name="retake" />, onSelect: openStudyAs, separatorBefore: true }]),
  ];

  const shortcutsButton = (
    <button ref={keysButton} type="button" className="pq-icon-button" aria-label="Keyboard shortcuts" onClick={() => setDialog('shortcuts')}>
      <Icon name="keyboard" />
    </button>
  );

  const taking = view === 'take';
  const crumb = taking ? quiz.title.trim() || 'New quiz' : 'New quiz';

  return (
    <>
    <div className="pq-app" hidden={studyAs.studying} data-phone={phone ? '' : undefined} data-view={view}>
      <header className="pq-bar" data-study-bar>
        {taking ? (
          <button type="button" className="pq-icon-button" aria-label="Back to editing" onClick={edit}><Icon name="left" /></button>
        ) : (
          <a className="pq-icon-button" href="/" aria-label="Back to home"><Icon name="left" /></a>
        )}
        {phone ? null : (
          <nav aria-label="Breadcrumb" className="pq-crumbs">
            <span>Practice quiz</span>
            <span aria-hidden="true">/</span>
            <span className="pq-crumb-now" aria-current="page">{crumb}</span>
          </nav>
        )}
        <span className="pq-spacer" />
        {shortcutsButton}
        {!phone && !taking ? saveButtons : null}
        {!phone && taking && !done ? (
          <button type="button" className="pq-button pq-button-quiet" onClick={edit}>
            <Icon name="edit" />
            Edit quiz
          </button>
        ) : null}
        {!taking ? (
          <button ref={moreButton} type="button" className="pq-icon-button" aria-label="More actions" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
            <Icon name="dots" />
          </button>
        ) : null}
        <Logo />
        {menu && !taking ? (
          <MoreMenu
            label="More actions"
            heading="Export"
            items={menuItems}
            opener={moreButton}
            onClose={(returnFocus) => {
              setMenu(false);
              if (returnFocus) moreButton.current?.focus();
            }}
          />
        ) : null}
      </header>

      <main className="pq-main" id="pq-main" data-view={view}>
        {taking ? (
          <Taker
            key={round}
            quiz={used.quiz}
            onEdit={edit}
            onPrint={() => {
              printFromMenu.current = false;
              setDialog('print');
            }}
            onPhase={onPhase}
          />
        ) : (
          <>
            <h1 className="sr-only">Practice quiz</h1>
            {problem ? <p key={problemCount} ref={problemBox} className="pq-error pq-problem" role="alert" data-testid="pq-problem">{problem.message}</p> : null}
            <Builder
              quiz={quiz}
              onQuiz={setQuiz}
              onAnnounce={setLive}
              onImport={() => importer.open()}
              importRef={importButton}
              problem={problem}
              focusRequest={focusRequest}
              onFocused={requestFocused}
            />
          </>
        )}
      </main>

      {phone && !taking ? <div className="pq-bottom-bar">{saveButtons}</div> : null}

      <p className="sr-only" role="status" aria-live="polite" data-testid="pq-live">{live}</p>

      <PrintSheet quiz={sheetQuiz} options={options} />

      {importer.node}
      {dialog === 'shortcuts' ? (
        <Dialog title="Keyboard shortcuts" onClose={() => setDialog(null)}>
          <dl className="pq-shortcuts">
            {SHORTCUTS.map(([keys, what]) => (
              <div key={keys} className="pq-shortcut">
                <dt>{keys}</dt>
                <dd>{what}</dd>
              </div>
            ))}
          </dl>
        </Dialog>
      ) : null}
      {dialog === 'print' ? (
        <Dialog
          title="Print"
          returnFocus={moreReturn}
          onClose={() => setDialog(null)}
          footer={
            <>
              <button type="button" className="pq-button pq-button-quiet" onClick={() => setDialog(null)}>Cancel</button>
              <button type="button" className="pq-button pq-button-primary" onClick={print}>
                <Icon name="print" />
                Print
              </button>
            </>
          }
        >
          <div className="pq-options-list">
            {(
              [
                ['showAnswers', 'Answer key on the last page'],
                ['shuffle', 'Shuffle questions'],
                ['nameDate', 'Name and date lines'],
              ] as const
            ).map(([key, label]) => (
              <button key={key} type="button" role="checkbox" aria-checked={options[key]} className="pq-print-option" onClick={() => setOptions({ ...options, [key]: !options[key] })}>
                <span className="pq-box pq-box-small" data-on={options[key] ? '' : undefined}>{options[key] ? <Icon name="check" size={16} /> : null}</span>
                {label}
              </button>
            ))}
          </div>
        </Dialog>
      ) : null}
    </div>
    {studyAs.screen}
    </>
  );
}

