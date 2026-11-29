/**
 * The shared shell of every math question page: the whole page is a scratch board (whiteboard in Daytime, chalkboard in
 * Evening) with one question box on top. Writing tools on the left, board controls at the bottom, a top bar with the
 * breadcrumb, logo, eye, calculator, rounding settings, tachyyy and close, and the box's own action row (read aloud, flag,
 * check or next). All the logic lives in src/lib/math-board; this file forwards pointer events and draws the result.
 *
 * The board is aria-hidden and never needed to answer: every question works with keys, taps or a mouse alone.
 */
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import '../styles/math-board.css';
import { BoardModel, PAPER_NAMES, ZOOM_FLOOR, zoomLabel, toLocal, type PointerInput, type ToolId } from '../lib/math-board/board';
import { CALC_KEYS, CALC_START, calcDisplay, calcKey, keyboardToCalc, type CalcState } from '../lib/math-board/calculator';
import { ROUNDING_ROWS, type RoundMode, type RoundUnit } from '../lib/math-board/rounding';
import { browserReadAloud, type ReadAloud } from '../lib/math-board/speech';
import type { ActivityId, Progress } from '../lib/math-board/problems';
import type { SeedLine, SeedLoop } from '../lib/math-board/seed';
import type { RoundingApi } from './mathrounding';
import { IconButton, Icon, ProgressBar, Lab, TachyyyTile, type IconName } from './ScratchBoardParts';

export interface SeedArt { lines: SeedLine[]; loops: SeedLoop[] }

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
  seed: SeedArt;
  rounding: RoundingApi;
  /** Open the calculator at the start, with this entry (the approved rendering shows it that way). */
  startCalc?: CalcState;
}

type Panel = 'calc' | 'set' | null;

/** Sets CSS custom properties through the CSSOM (allowed by the page's CSP, unlike a style attribute). */
const setVars = (el: Element | null, vars: Record<string, string | number>) => {
  if (!(el instanceof HTMLElement) && !(el instanceof SVGElement)) return;
  for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, String(v));
};

const LOOP_PATH = 'M-70 4C-72-30 60-34 72-4C80 26-50 34-74 10C-78 2-72-8-60-14';

function Seed({ art }: { art: SeedArt }) {
  return (
    <div className="mb-seed" aria-hidden="true" data-testid="board-seed">
      {art.lines.map((l) => (
        <span key={l.t} className="mb-seed-line" data-c={l.c} ref={(el) => setVars(el, { '--x': l.x, '--y': l.y, '--size': l.size, '--px': l.px, '--py': l.py, '--psize': l.psize })}>{l.t}</span>
      ))}
      {art.loops.map((l, i) => (
        <svg key={i} className="mb-seed-loop" viewBox="-90 -45 180 90" preserveAspectRatio="none" ref={(el) => setVars(el, { '--x': l.x, '--y': l.y, '--w': l.w, '--h': l.h, '--px': l.px, '--py': l.py })}>
          <path d={LOOP_PATH} />
        </svg>
      ))}
    </div>
  );
}

function Tog({ label, pressed, onClick, children, testId }: { label: string; pressed: boolean; onClick: () => void; children: ReactNode; testId?: string }) {
  return (
    <button type="button" className="mb-tog" aria-label={label} aria-pressed={pressed} onClick={onClick} data-testid={testId}>
      <span>{children}</span>
    </button>
  );
}

const TOOLS: Array<{ id: ToolId; label: string; icon: IconName }> = [
  { id: 'pen', label: 'marker', icon: 'pen' },
  { id: 'pencil', label: 'pencil', icon: 'pencil' },
  { id: 'hi', label: 'highlighter', icon: 'hi' },
  { id: 'eraser', label: 'eraser', icon: 'eraser' },
  { id: 'hand', label: 'pointer: stop writing', icon: 'hand' },
];
const INK_NAMES = ['dark ink', 'blue ink', 'red ink'];
const SIZE_NAMES = ['thin line', 'medium line', 'thick line'];

export default function ScratchBoard(props: BoardProps) {
  const { activity, crumbs, backHref, closeHref, homeHref, flagHref, kicker, trail, progress, children, primary, extraActions, afterPrimary, speech, seed, rounding, startCalc } = props;
  const model = useRef<BoardModel>(null as unknown as BoardModel);
  if (!model.current) model.current = new BoardModel();
  const m = model.current;
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const rootRef = useRef<HTMLDivElement>(null);
  const padRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState<Panel>(startCalc ? 'calc' : null);
  const [focus, setFocus] = useState(false);
  const [calc, setCalc] = useState<CalcState>(startCalc ?? CALC_START);
  const [race, setRace] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [reader, setReader] = useState<ReadAloud | null>(null);

  // The question box shrinks with the zoom; the action row inside counter-scales (CSS zoom) so its buttons stay 44 px.
  useLayoutEffect(() => { setVars(rootRef.current, { '--mb-zoom': m.zoom }); });

  // On narrow screens the sample handwriting sits just under the box: tell the CSS where the box ends.
  useLayoutEffect(() => {
    const box = boxRef.current;
    const pad = padRef.current;
    if (!box || !pad) return;
    const place = () => setVars(rootRef.current, { '--mb-seed-top': Math.round(box.getBoundingClientRect().bottom - pad.getBoundingClientRect().top) });
    place();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(place);
    ro.observe(box);
    ro.observe(pad);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const r = browserReadAloud();
    setReader(r);
    const off = r.subscribe(() => setPlaying(r.playing));
    return () => { off(); r.stop(); };
  }, []);
  useEffect(() => { reader?.stop(); }, [speech, reader]);

  // tachyyy mode: a plain stopwatch to race (one tick a second).
  useEffect(() => {
    if (race === null) return;
    const t = window.setInterval(() => setRace((s) => (s === null ? s : s + 1)), 1000);
    return () => window.clearInterval(t);
  }, [race === null]); // eslint-disable-line react-hooks/exhaustive-deps

  const inputFrom = useCallback((e: PointerEvent): PointerInput => {
    const pad = padRef.current!.getBoundingClientRect();
    const box = boxRef.current!.getBoundingClientRect();
    const r1 = (n: number) => Math.round(n * 10) / 10;
    return { board: [r1(e.clientX - pad.left), r1(e.clientY - pad.top)], box: toLocal(e.clientX, e.clientY, box, m.zoom), pressure: e.pressure, pointerType: e.pointerType };
  }, [m]);

  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (m.down(inputFrom(e), performance.now())) {
      try { padRef.current?.setPointerCapture(e.pointerId); } catch { /* the pointer is gone */ }
      e.preventDefault();
    }
    redraw();
  };
  const onMove = (e: PointerEvent) => {
    const native = e as PointerEvent & { getCoalescedEvents?: () => PointerEvent[] };
    const list = (m.active && native.getCoalescedEvents?.()) || [];
    if (list.length > 1) {
      const pad = padRef.current!.getBoundingClientRect();
      const box = boxRef.current!.getBoundingClientRect();
      for (const c of list) m.move({ board: [Math.round((c.clientX - pad.left) * 10) / 10, Math.round((c.clientY - pad.top) * 10) / 10], box: toLocal(c.clientX, c.clientY, box, m.zoom), pressure: c.pressure, pointerType: c.pointerType }, performance.now());
    } else m.move(inputFrom(e), performance.now());
    if (m.active) redraw();
  };
  const onUp = (e: PointerEvent) => { m.up({ pointerType: e.pointerType }, performance.now()); redraw(); };

  // The writing surface is a drawing area only (aria-hidden); every question and tool works from the keyboard without it.
  // Its pointer listeners are added here rather than as props, so the page never offers a pointer-only control to a screen reader.
  const padHandlers = useRef({ onDown, onMove, onUp });
  padHandlers.current = { onDown, onMove, onUp };
  useEffect(() => {
    const pad = padRef.current;
    if (!pad) return;
    const down = (e: PointerEvent) => padHandlers.current.onDown(e);
    const move = (e: PointerEvent) => padHandlers.current.onMove(e);
    const up = (e: PointerEvent) => padHandlers.current.onUp(e);
    pad.addEventListener('pointerdown', down);
    pad.addEventListener('pointermove', move);
    pad.addEventListener('pointerup', up);
    pad.addEventListener('pointercancel', up);
    return () => {
      pad.removeEventListener('pointerdown', down);
      pad.removeEventListener('pointermove', move);
      pad.removeEventListener('pointerup', up);
      pad.removeEventListener('pointercancel', up);
    };
  }, []);

  const act = (fn: () => void) => () => { fn(); redraw(); };
  /** Tapping the highlighter or eraser again hands the page back to the question (the pointer). */
  const chooseTool = (t: ToolId) => act(() => m.setTool(m.tool === t && (t === 'hi' || t === 'eraser') ? 'hand' : t));

  const toggle = (p: Exclude<Panel, null>) => () => setPanel((cur) => (cur === p ? null : p));
  const toggleFocus = () => setFocus((f) => { if (!f) setPanel(null); return !f; });

  const speak = () => reader?.toggle(speech);

  const onCalcKeys = (e: React.KeyboardEvent) => {
    const k = keyboardToCalc(e.key);
    if (!k || e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.target as HTMLElement).tagName === 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) return;
    e.preventDefault();
    setCalc((c) => calcKey(c, k));
  };

  const disp = calcDisplay(calc);
  const clock = race === null ? '' : `${Math.floor(race / 60)}:${String(race % 60).padStart(2, '0')}`;
  const paperLabel = `paper: ${PAPER_NAMES[m.paper]}. tap to change`;
  const covering = m.overBox;

  const boardCtl = (
    <>
      <IconButton icon={m.paper} label={paperLabel} variant="bare" onClick={act(() => m.cyclePaper())} testId="paper" />
      <IconButton icon="undo" label="undo" variant="bare" onClick={act(() => m.undo())} testId="undo" />
      <IconButton icon="redo" label="redo" variant="bare" onClick={act(() => m.redo())} testId="redo" />
      <IconButton icon="wipe" label="wipe the board clean" variant="bare" onClick={act(() => m.wipe())} testId="wipe" />
    </>
  );
  const zoomCtl = (
    <>
      <IconButton icon="zoomout" label="zoom out: more room to write" variant="bare" onClick={act(() => m.zoomOut())} testId="zoom-out" />
      <IconButton icon="zoomin" label="zoom in" variant="bare" onClick={act(() => m.zoomIn())} testId="zoom-in" />
      {m.zoomed ? <span className="mb-pct" data-testid="zoom-pct">{zoomLabel(m.zoom)}</span> : null}
    </>
  );

  return (
    <div className="mb-root" ref={rootRef} data-activity={activity} data-focus={focus ? 'true' : 'false'} data-testid="board-root" data-practice-page={activity} data-zoom={m.zoom} data-floor={ZOOM_FLOOR}>
      <div className="mb-surface">
        <div className="mb-paper" data-paper={m.paper} aria-hidden="true" data-testid="board-paper" />
        <svg className="mb-grain" aria-hidden="true" focusable="false">
          <filter id="mb-chalk" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" /><feColorMatrix type="saturate" values="0" /></filter>
          <rect width="100%" height="100%" fill="none" filter="url(#mb-chalk)" />
        </svg>

        <div
          className="mb-pad"
          ref={padRef}
          aria-hidden="true"
          data-testid="board-pad"
          data-tool={m.tool}
          data-over={covering ? 'true' : 'false'}
          data-strokes={m.strokes.length}
        >
          {m.seed ? <Seed art={seed} /> : null}
          <svg className="mb-ink-layer" focusable="false" data-testid="board-strokes">
            {m.under.map((s) => (<path key={s.id} className={`mb-stroke mb-ink-${s.ink}`} d={s.d} strokeWidth={s.w} opacity={s.o} data-tool={s.tool} />))}
          </svg>
        </div>

        {/* A div, not a header: a practice page is a full-screen focused screen with no site header (tests/e2e/sticky-header-overlap.spec.ts), like a game page. */}
        <div className="mb-top" role="group" aria-label="practice controls">
          <div className="mb-top-l">
            <IconButton icon="back" label="back to the module" href={backHref} />
            <IconButton icon="eye" label="hide the tools for a clean board" pressed={focus} onClick={toggleFocus} phoneOnly />
            <ol className="mb-crumbs" aria-label="you are here">
              {crumbs.map((c, i) => (<li key={c} aria-current={i === crumbs.length - 1 ? 'page' : undefined}>{c}</li>))}
            </ol>
          </div>
          <a className="mb-logo" href={homeHref} aria-label="cueory, nursing math home">
            <span className="logo" aria-hidden="true">
              <img className="logo-day" src="/brand/v1/logo-full-light-480.png" alt="" width={480} height={151} decoding="async" loading="eager" data-image-priority="header" draggable={false} />
              <img className="logo-evening" src="/brand/v1/logo-full-dark-480.png" alt="" width={480} height={151} decoding="async" loading="eager" data-image-priority="header" draggable={false} />
            </span>
          </a>
          <div className="mb-top-r">
            <IconButton icon="eye" label="hide the tools for a clean board" pressed={focus} onClick={toggleFocus} hidePhone testId="focus" />
            {clock ? <output className="mb-clock" aria-label="time on this question" data-testid="race-clock">{clock}</output> : null}
            <IconButton icon="calc" label="calculator" pressed={panel === 'calc'} onClick={toggle('calc')} testId="calc-button" />
            <IconButton icon="sliders" label="rounding settings" pressed={panel === 'set'} onClick={toggle('set')} testId="rounding-button" />
            <IconButton label="tachyyy mode: race the clock" variant="tach" pressed={race !== null} onClick={() => setRace((r) => (r === null ? 0 : null))} hidePhone testId="tachyyy-button"><TachyyyTile /></IconButton>
            <IconButton icon="close" label="close practice" href={closeHref} />
          </div>
        </div>

        {!focus ? (
          <section className="mb-palette" aria-label="writing tools">
            <div className="mb-pal-col">
              {TOOLS.map((t) => (
                <Tog key={t.id} label={t.label} pressed={m.tool === t.id} onClick={chooseTool(t.id)} testId={`tool-${t.id}`}><Icon name={t.icon} /></Tog>
              ))}
            </div>
            <div className="mb-pal-col">
              {INK_NAMES.map((n, i) => (
                <Tog key={n} label={n} pressed={m.ink === i} onClick={act(() => m.setInk(i as 0 | 1 | 2))} testId={`ink-${i}`}><span className="mb-sw" data-i={i} /></Tog>
              ))}
              <span className="mb-pal-sep" aria-hidden="true" />
              {SIZE_NAMES.map((n, i) => (
                <Tog key={n} label={n} pressed={m.size === i} onClick={act(() => m.setSize(i as 0 | 1 | 2))} testId={`size-${i}`}><span className="mb-sz" data-s={i} /></Tog>
              ))}
            </div>
          </section>
        ) : null}

        <div className="mb-stage">
          <div className="mb-box" ref={boxRef} data-testid="question-box">
            <div className="mb-phone-prog" aria-hidden="true">{progress ? <ProgressMini p={progress} /> : null}</div>
            <div className="mb-card">
              <div className="mb-head">
                <Lab tone="accent">{kicker}</Lab>
                {progress ? <ProgressBar p={progress} /> : trail ? <Lab>{trail}</Lab> : <span />}
              </div>
              {children}
              <div className="mb-actions" data-testid="box-actions">
                <span className="mb-sample" data-testid="sample-label">sample, held for nurse review</span>
                <IconButton icon="speaker" label={playing ? 'stop reading aloud' : 'read the question aloud'} variant="bare" playing={playing} pressed={playing} onClick={speak} disabled={reader !== null && !reader.supported} testId="read-aloud" />
                {extraActions}
                <IconButton icon="flag" label="flag this question" variant="bare" href={flagHref} testId="flag" />
                <IconButton icon={primary.icon} label={primary.label} variant="solid" isize={22} onClick={primary.onClick} href={primary.href} testId="primary-action" />
                {afterPrimary}
              </div>
            </div>
            <svg className="mb-marks" aria-hidden="true" focusable="false" data-testid="box-marks">
              {m.over.map((s) => (<path key={s.id} className={`mb-stroke mb-ink-${s.ink}`} d={s.d} strokeWidth={s.w} opacity={s.o} data-tool={s.tool} />))}
            </svg>
          </div>
        </div>

        {panel === 'calc' && !focus ? (
          <section className="mb-panel" data-p="calc" aria-label="calculator" onKeyDown={onCalcKeys} data-testid="calc-panel">
            <div className="mb-panel-head"><Lab>calculator</Lab><IconButton icon="close" label="close the calculator" variant="bare" isize={18} onClick={() => setPanel(null)} /></div>
            <output className="mb-calc-screen" aria-live="polite">
              <span className="mb-calc-top">{disp.top}</span>
              <span className="mb-calc-main" data-testid="calc-main">{disp.main}</span>
            </output>
            <div className="mb-calc-keys">
              {CALC_KEYS.map(([id, face, name]) => {
                const op = ['div', 'mul', 'sub', 'add', 'C', 'bk', 'lp', 'rp', 'pct'].includes(id);
                return (
                  <button key={id} type="button" className="mb-key" data-op={op ? 'true' : undefined} aria-label={name} onClick={() => setCalc((c) => calcKey(c, face))}>
                    {id === 'bk' ? <Icon name="bksp" size={18} /> : face}
                  </button>
                );
              })}
            </div>
            <button type="button" className="mb-key-eq" aria-label="equals" onClick={() => setCalc((c) => calcKey(c, '='))}>=</button>
            <p className="mb-note">your setup still counts. the calculator only does the arithmetic.</p>
          </section>
        ) : null}

        {panel === 'set' && !focus ? (
          <section className="mb-panel" data-p="set" aria-label="rounding settings" data-testid="rounding-panel">
            <div className="mb-panel-head"><Lab>rounding</Lab><IconButton icon="close" label="close rounding settings" variant="bare" isize={18} onClick={() => setPanel(null)} /></div>
            {ROUNDING_ROWS.map((row) => (
              <label className="mb-set-row" key={row.unit}>
                <span>{row.label}</span>
                <select className="mb-select" value={rounding.settings[row.unit]} onChange={(e) => rounding.set(row.unit as RoundUnit, e.target.value as RoundMode)} data-testid={`round-${row.unit}`}>
                  {row.options.map((o) => (<option key={o.mode} value={o.mode}>{o.label}</option>))}
                </select>
              </label>
            ))}
            <p className="mb-note">set to this course&apos;s defaults. your instructor&apos;s rule wins.</p>
          </section>
        ) : null}

        {covering && !focus ? (
          <p className="mb-hint" role="status" data-testid="board-hint">
            <span className="mb-hint-wide">tap the pointer to answer</span>
            <span className="mb-hint-phone">tap the tool again to answer</span>
          </p>
        ) : null}

        {!focus ? (
          <>
            <div className="mb-dock">
              <div className="mb-dock-l">{boardCtl}<span className="mb-dock-gap" aria-hidden="true" />{zoomCtl}</div>
            </div>
            <section className="mb-strip" aria-label="writing tools">
              <Tog label="marker" pressed={m.tool === 'pen'} onClick={chooseTool('pen')}><Icon name="pen" /></Tog>
              <Tog label="highlighter" pressed={m.tool === 'hi'} onClick={chooseTool('hi')}><Icon name="hi" /></Tog>
              <Tog label="eraser" pressed={m.tool === 'eraser'} onClick={chooseTool('eraser')}><Icon name="eraser" /></Tog>
              <button type="button" className="mb-tog" aria-label={`change color: ${INK_NAMES[m.ink]}`} onClick={act(() => m.cycleInk())}><span className="mb-sw" data-i={m.ink} /></button>
              <IconButton icon={m.paper} label={paperLabel} variant="bare" onClick={act(() => m.cyclePaper())} />
              <IconButton icon="undo" label="undo" variant="bare" onClick={act(() => m.undo())} />
              <IconButton icon="wipe" label="wipe the board clean" variant="bare" onClick={act(() => m.wipe())} />
            </section>
            <div className="mb-more" aria-label="more board controls" role="group">
              <IconButton icon="redo" label="redo" variant="bare" onClick={act(() => m.redo())} />
              {zoomCtl}
            </div>
          </>
        ) : null}
        <div className="mb-dock mb-dock-tach">
          <span className="mb-dock-tach-btn">
            <IconButton label="tachyyy mode: race the clock" variant="tach" pressed={race !== null} onClick={() => setRace((r) => (r === null ? 0 : null))}><TachyyyTile /></IconButton>
          </span>
        </div>

      </div>
      {(['tl', 'tr', 'bl', 'br'] as const).map((at) => (<span key={at} className="mb-cap" data-at={at} aria-hidden="true" />))}
    </div>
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
