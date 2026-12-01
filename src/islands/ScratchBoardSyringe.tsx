/** Measure it: pull a draggable 1 mL syringe's plunger to the dose, then check. Arrow keys nudge the plunger. */
import { useEffect, useId, useState } from 'react';
import { checkSyringe, clampV, nudgeFromKey, plungerX, readingText, syringeHint, syringeLabels, syringeTicks, SYRINGE_X0, type SyringeResult } from '../lib/math-board/syringe';
import { typingTarget } from '../lib/math-board/choices';
import { readScript } from '../lib/math-board/speech';
import { buildSeed } from '../lib/math-board/seed';
import type { SyringeProblem } from '../lib/math-board/problems';
import ScratchBoard from './ScratchBoard';
import { Art, Chip, Feedback, IconButton, Lab, LabelBox, OrderCard, Rich } from './ScratchBoardParts';
import { useRounding } from './mathrounding';
import type { ActivityProps } from './mathnav';

const TICKS = syringeTicks();
const LABELS = syringeLabels();

export function SyringeDrawing({ v }: { v: number }) {
  const sx = plungerX(v);
  const id = useId();
  const grad = `${id}-barrel`;
  return (
    <svg className="mb-syringe" viewBox="0 0 784 112" role="img" aria-label={`syringe with the plunger at ${readingText(v)} mL`} focusable="false" data-testid="syringe-drawing" data-v={v}>
      <defs>
        <linearGradient id={grad} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="mb-syr-ga" />
          <stop offset="0.55" className="mb-syr-gb" />
          <stop offset="1" className="mb-syr-gc" />
        </linearGradient>
      </defs>
      <rect className="mb-syr-needle" x="0" y="58" width="46" height="2" rx="1" />
      <rect className="mb-syr-collar" x="44" y="51" width="14" height="16" rx="3" />
      <rect className="mb-syr-hub" x="56.75" y="54.75" width="6.5" height="8.5" />
      <rect className="mb-barrel" x="62.75" y="32.75" width="352.5" height="52.5" rx="4" fill={`url(#${grad})`} />
      <rect className="mb-syr-liquid" x="64" y="34" width={sx - SYRINGE_X0} height="50" />
      <rect className="mb-syr-rod" x={sx + 14} y="52.75" width="348.5" height="12.5" />
      <rect className="mb-syr-rubber" x={sx} y="34" width="14" height="50" rx="2" />
      <rect className="mb-syr-shine" x={sx + 4} y="34" width="1" height="50" />
      <rect className="mb-syr-shine" x={sx + 9} y="34" width="1" height="50" />
      {TICKS.map((t) => (<line key={t.v} className="mb-syr-tick" x1={t.x + 0.5} x2={t.x + 0.5} y1="34" y2={34 + t.len} />))}
      {LABELS.map((l) => (<text key={l.text} className="mb-syr-num" x={l.x} y="103" fontSize="12">{l.text}</text>))}
      <rect className="mb-syr-flange" x="414.75" y="20.75" width="5.5" height="76.5" rx="2.5" />
      <rect className="mb-syr-flange" x={sx + 364.75} y="28.75" width="7.5" height="60.5" rx="3.5" />
    </svg>
  );
}

export default function ScratchBoardSyringe({ problem: p, nav, worked }: ActivityProps<SyringeProblem>) {
  const rounding = useRounding();
  const [v, setV] = useState(p.startV);
  const [checked, setChecked] = useState(false);
  const [round, setRound] = useState(0); // a new question: the writing area starts empty
  const result: SyringeResult = checkSyringe(v, p.targetV, checked);
  const set = (n: number) => { setV(clampV(n)); setChecked(false); };

  // Arrow keys nudge the plunger from anywhere on the page except a field that wants them. On the slider itself the page does the nudge too (the same step, once).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      // Enter checks the dose, except on a button or link (which Enter presses) and in a field that is not the slider.
      if (e.key === 'Enter') {
        const tag = (t?.tagName ?? '').toUpperCase();
        if (tag === 'BUTTON' || tag === 'A' || tag === 'SELECT' || tag === 'TEXTAREA') return;
        e.preventDefault();
        setChecked(true);
        return;
      }
      if (typingTarget(t) && t?.getAttribute('type') !== 'range') return;
      if (!e.key.startsWith('Arrow')) return;
      const n = nudgeFromKey(v, e.key, e.shiftKey);
      if (n === null) return;
      e.preventDefault();
      set(n);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const side = (
    <div className="mb-syr-side">
      <div className="mb-order-side">
        <Art name="vial" h={88} />
        <LabelBox label={p.label} wide />
      </div>
      <Chip tone="bad" icon="alert">{p.alert}</Chip>
    </div>
  );
  const sliderId = useId();
  const speech = readScript({ text: p.order.map((r) => `${r.k}: ${r.v}`).join('. ') });

  return (
    <ScratchBoard
      activity="measure-it"
      {...nav}
      kicker={p.kicker}
      trail={p.trail}
      speech={speech}
      seed={buildSeed('measure-it', p.scratch)}
      questionKey={`${p.id}:${round}`}
      rounding={rounding}
      primary={{ label: 'check my dose', icon: 'check', onClick: () => setChecked(true) }}
      afterPrimary={<IconButton icon="arrow" label="next question" variant="ghost" onClick={() => { setRound((n) => n + 1); setV(p.startV); setChecked(false); }} testId="next" />}
    >
      <OrderCard rows={p.order} side={side} />
      <div className="mb-stagebox">
        <div className="mb-reading-row">
          <label htmlFor={sliderId} className="mb-lab">pull the plunger</label>
          <output className="mb-reading" data-testid="syringe-reading">{readingText(v)}<small> mL</small></output>
        </div>
        <SyringeDrawing v={v} />
        <div className="mb-slide">
          <IconButton icon="minus" label="a little less" onClick={() => set(v - 1)} testId="syringe-less" />
          <input id={sliderId} className="mb-range" type="range" min={0} max={100} step={1} value={v} onChange={(e) => set(Number(e.target.value))} aria-valuetext={`${readingText(v)} mL`} data-testid="plunger" />
          <IconButton icon="plus" label="a little more" onClick={() => set(v + 1)} testId="syringe-more" />
        </div>
      </div>
      <CueLine setup={p.setup} open={worked} />
      <div className="mb-feedslot" data-testid="syringe-feed">
        {result === 'idle' ? <Feedback tone="info">{p.idle}</Feedback> : null}
        {result === 'right' ? <Feedback tone="good" testId="syringe-result"><Rich text={p.feedRight} /></Feedback> : null}
        {result === 'more' || result === 'less' ? <Feedback tone="bad" testId="syringe-result"><strong>not yet.</strong> {syringeHint(result)}</Feedback> : null}
      </div>
    </ScratchBoard>
  );
}

function CueLine({ setup, open: start }: { setup: string; open: boolean }) {
  const [open, setOpen] = useState(start);
  return (
    <div className="mb-cue">
      <IconButton icon="cue" label={open ? 'hide the cue' : 'show a cue'} pressed={open} onClick={() => setOpen((o) => !o)} testId="cue" />
      {open ? <span className="mb-cue-line" data-testid="cue-line">{setup}</span> : <Lab>need a hint? tap the bulb</Lab>}
    </div>
  );
}
