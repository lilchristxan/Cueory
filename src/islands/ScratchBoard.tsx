/**
 * The shared shell of every math question page: the whole page is a scratch board (whiteboard in Daytime, chalkboard in
 * Evening) with one question box on top. Writing tools on the left, board controls at the bottom, a top bar with the
 * breadcrumb, logo, eye, calculator, tachyyy and close, and the box's own action row (read aloud, flag,
 * check or next). All the logic lives in src/lib/math-board; this file forwards pointer events and draws the result.
 *
 * The board is aria-hidden and never needed to answer: every question works with keys, taps or a mouse alone.
 */
import FullscreenButton from './FullscreenButton';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { CalcState } from '../lib/math-board/calculator';
import { browserReadAloud, type ReadAloud } from '../lib/math-board/speech';
import type { ActivityId, Progress } from '../lib/math-board/problems';
import BoardShell from './BoardShell';
import PracticeMoreMenu from './PracticeMoreMenu';
import { CalculatorPanel, usePanels } from './ScratchBoardPanels';
import { IconButton, ProgressBar, Lab, TachyyyTile, type IconName } from './ScratchBoardParts';
import type { PretestBar } from './mathnav';


export interface BoardProps {
  activity: ActivityId;
  crumbs: string[];
  backHref: string;
  closeHref: string;
  homeHref: string;
  flagHref: string;
  kicker: string;
  trail?: string;
  progress?: Progress;
  children: ReactNode;
  primary: { label: string; icon: IconName; onClick?: () => void; href?: string };
  /** Buttons between read-aloud and flag (for example "show the other two methods"). */
  extraActions?: ReactNode;
  /** A quieter button after the main one (for example "next question" after "check my dose"). */
  afterPrimary?: ReactNode;
  /** What read-aloud says: the question and its choices. */
  speech: string;
  /** Changes when the next question opens, so the writing area starts empty. */
  questionKey?: string | number;
  /** Open the calculator at the start, with this entry (the approved rendering shows it that way). */
  startCalc?: CalcState;
  /** Only on the pre-test: the question count line and the skip button. */
  pretest?: PretestBar;
}

export default function ScratchBoard(props: BoardProps) {
  const { activity, crumbs, backHref, closeHref, homeHref, flagHref, kicker, trail, progress, children, primary, extraActions, afterPrimary, speech, questionKey, startCalc, pretest } = props;
  const countRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (pretest?.focus) countRef.current?.focus(); }, [pretest?.focus]);
  const { panel, setPanel, calc, setCalc, toggle } = usePanels(startCalc);
  const [playing, setPlaying] = useState(false);
  const [reader, setReader] = useState<ReadAloud | null>(null);
  const [canRead, setCanRead] = useState(false);

  useEffect(() => {
    const r = browserReadAloud();
    setReader(r);
    setCanRead(r.canRead);
    const off = r.subscribe(() => setPlaying(r.playing));
    // The voice list can fill in after load; a loaded list with no usable voice hides the button instead of leaving it dead.
    const unwatch = r.watchVoices(() => setCanRead(r.canRead));
    return () => { unwatch(); off(); r.stop(); };
  }, []);
  useEffect(() => { reader?.stop(); }, [speech, reader]);

  const speak = () => reader?.toggle(speech);

  return (
    <BoardShell
      activity={activity}
      questionKey={questionKey}
      onFocusChange={(f) => { if (f) setPanel(null); }}
      top={({ focus, toggleFocus, race, clock, toggleRace }) => (
        <header className="mb-top">
          {/* The board's own top bar is the page's top region (a real header element). A practice page is a full-screen focused screen with no site header (tests/e2e/sticky-header-overlap.spec.ts). */}
          <div className="mb-top-l">
            <IconButton icon="back" label={pretest ? 'Back to the course' : 'Back to the module'} href={backHref} variant="bare" />
            <ol className="mb-crumbs" aria-label="You are here">
              {crumbs.map((c, i) => (<li key={c} aria-current={i === crumbs.length - 1 ? 'page' : undefined}>{c}</li>))}
            </ol>
          </div>
          <a className="mb-logo" href={homeHref} aria-label="cueory, Nursing Math home">
            <span className="logo" aria-hidden="true">
              <img className="logo-day" src="/brand/v1/logo-full-light-480.png" alt="" width={480} height={151} decoding="async" loading="eager" data-image-priority="header" draggable={false} />
              <img className="logo-evening" src="/brand/v1/logo-full-dark-480.png" alt="" width={480} height={151} decoding="async" loading="eager" data-image-priority="header" draggable={false} />
            </span>
          </a>
          <div className="mb-top-r">
            <IconButton icon="eye" label="Hide the tools for a clean board" pressed={focus} onClick={toggleFocus} hidePhone testId="focus" />
            {clock ? <output className="mb-clock" aria-label="Time on this question" data-testid="race-clock">{clock}</output> : null}
            <IconButton icon="calc" label="Calculator" pressed={panel === 'calc'} onClick={toggle('calc')} testId="calc-button" />
            <IconButton label="tachyyy mode: race the clock" variant="tach" pressed={race !== null} onClick={toggleRace} hidePhone testId="tachyyy-button"><TachyyyTile /></IconButton>
            <FullscreenButton className="mb-btn" extra={{ 'data-v': 'ghost', 'data-hide-phone': 'true' }} />
            <IconButton icon="close" label={pretest ? 'close the pre-test' : 'close practice'} href={closeHref} hidePhone />
            <PracticeMoreMenu focus={focus} toggleFocus={toggleFocus} fullscreen closeHref={closeHref} closeLabel={pretest ? 'Close the pre-test' : 'Close practice'} />
          </div>
        </header>
      )}
      panels={({ focus }) => (
        <>
          {panel === 'calc' && !focus ? <CalculatorPanel calc={calc} setCalc={setCalc} onClose={() => setPanel(null)} /> : null}
        </>
      )}
    >
      <div className="mb-phone-prog" aria-hidden="true">{progress ? <ProgressMini p={progress} /> : null}</div>
      <div className="mb-card">
        {pretest ? <p className="mb-pretest-count" ref={countRef} tabIndex={-1} data-testid="pretest-count">{pretest.count}</p> : null}
        <div className="mb-head">
          <Lab tone="accent">{kicker}</Lab>
          {progress ? <ProgressBar p={progress} /> : trail ? <Lab>{trail}</Lab> : <span />}
        </div>
        <div data-question-scope>{children}</div>
        <div className="mb-actions" data-testid="box-actions">
          <span className="mb-sample" data-testid="sample-label">Sample, held for nurse review</span>
          {canRead ? <IconButton icon="speaker" label={playing ? 'Stop reading aloud' : 'Read the question aloud'} variant="bare" playing={playing} pressed={playing} onClick={speak} testId="read-aloud" /> : null}
          {extraActions}
          <IconButton icon="flag" label="Flag this question" variant="bare" href={flagHref} testId="flag" />
          <IconButton icon={primary.icon} label={primary.label} variant="solid" isize={22} onClick={primary.onClick} href={primary.href} testId="primary-action" />
          {afterPrimary}
          {pretest?.showSkip ? <button type="button" className="mb-dontknow mb-pretest-skip" onClick={pretest.onSkip} data-testid="pretest-skip">Skip — I don't know this yet</button> : null}
        </div>
      </div>
    </BoardShell>
  );
}

function ProgressMini({ p }: { p: Progress }) {
  return (
    <>
      <span className="mb-segs">
        {Array.from({ length: p.total }, (_, i) => (<span key={i} className="mb-seg" data-s={i < p.n - 1 ? 'done' : i === p.n - 1 ? 'cur' : undefined} />))}
      </span>
      <span className="mb-count">{String(p.n).padStart(2, '0')} / {String(p.total).padStart(2, '0')}</span>
    </>
  );
}
