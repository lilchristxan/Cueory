/** Measure it: pull a draggable 1 mL syringe's plunger to the dose, then check. Arrow keys nudge the plunger. */
import { useEffect, useState } from 'react';
import { checkSyringe, clampV, nudgeFromKey, syringeHint, type SyringeResult } from '../lib/math-board/syringe';
import { SYRINGE_SPECS } from '../lib/medkit/specs';
import { typingTarget } from '../lib/math-board/choices';
import { readScript } from '../lib/math-board/speech';
import type { SyringeProblem } from '../lib/math-board/problems';
import ScratchBoard from './ScratchBoard';
import MedContainer from './medkit/MedContainer';
import Syringe from './medkit/Syringe';
import { Chip, Feedback, IconButton, OrderCard, Rich } from './ScratchBoardParts';
import type { ActivityProps } from './mathnav';

const SPEC = SYRINGE_SPECS['tb-1ml'];

export default function ScratchBoardSyringe({ problem: p, nav, worked }: ActivityProps<SyringeProblem>) {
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
      <MedContainer label={p.label} size="sm" testId="measure-container" />
      <Chip tone="bad" icon="alert">{p.alert}</Chip>
    </div>
  );
  const speech = readScript({ text: p.order.map((r) => `${r.k}: ${r.v}`).join('. ') });

  return (
    <ScratchBoard
      activity="measure-it"
      {...nav}
      kicker={p.kicker}
      trail={p.trail}
      speech={speech}
      questionKey={`${p.id}:${round}`}
      primary={{ label: 'Check my dose', icon: 'check', onClick: () => setChecked(true) }}
      afterPrimary={<IconButton icon="arrow" label="Next question" variant="ghost" onClick={() => { setRound((n) => n + 1); setV(p.startV); setChecked(false); }} testId="next" />}
    >
      <OrderCard rows={p.order} side={side} />
      <div className="mb-stagebox">
        <Syringe spec={SPEC} value={v / 100} onChange={(n) => set(Math.round(n * 100))} size="lg" label="Syringe, 1 mL" testId="syringe" />
      </div>
      <CueLine setup={p.setup} open={worked} />
      <div className="mb-feedslot" data-testid="syringe-feed">
        {result === 'idle' ? <Feedback tone="info">{p.idle}</Feedback> : null}
        {result === 'right' ? <Feedback tone="good" testId="syringe-result"><Rich text={p.feedRight} /></Feedback> : null}
        {result === 'more' || result === 'less' ? <Feedback tone="bad" testId="syringe-result"><strong>Not yet.</strong> {syringeHint(result)}</Feedback> : null}
      </div>
    </ScratchBoard>
  );
}

function CueLine({ setup, open: start }: { setup: string; open: boolean }) {
  const [open, setOpen] = useState(start);
  return (
    <div className="mb-cue">
      <IconButton icon="cue" label={open ? 'Hide the cue' : 'Show a cue'} pressed={open} onClick={() => setOpen((o) => !o)} testId="cue" />
      {open ? <span className="mb-cue-line" data-testid="cue-line">{setup}</span> : null}
    </div>
  );
}
