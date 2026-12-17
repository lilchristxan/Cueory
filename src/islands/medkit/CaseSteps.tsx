/**
 * The body of each case-study step: the one thing the student acts on. The screen around it (tracker, chart, heading,
 * Check and feedback) is in CaseStudy.tsx; what was chosen comes in as `ui` and goes out through `set`.
 */
import { useState } from 'react';
import { checkCaption, clockName, patientName, supplyName, type StepUi } from '../../lib/medkit/caseui';
import { SYRINGE_SPECS } from '../../lib/medkit/specs';
import type { CaseStep, DrugLabelData, PatientBand } from '../../lib/medkit/types';
import { Feedback } from '../ScratchBoardParts';
import { BodyMap } from './BodyMap';
import { ChoiceGrid } from './ChoiceGrid';
import { Clock } from './Clock';
import { DrugLabel } from './DrugLabel';
import { MedContainer } from './MedContainer';
import { PillTray } from './PillTray';
import { Syringe } from './Syringe';
import { Wristband } from './Wristband';

export interface StepBodyProps {
  step: CaseStep;
  labels: DrugLabelData[];
  patients: PatientBand[];
  ui: StepUi;
  set: (patch: Partial<StepUi>) => void;
  /** Hands in "hold the dose and ask" at once. */
  onHold: () => void;
  /** Wider than a phone: bigger pictures. */
  wide: boolean;
  /** The step was answered right: the answer stays as it is. */
  locked: boolean;
}

const cols = (n: number): 2 | 3 | 4 => (n >= 4 ? 4 : n === 3 ? 3 : 2);

export function StepBody(props: StepBodyProps) {
  const { step, labels, patients, ui, set, onHold, wide, locked } = props;
  const label = (id: string) => labels.find((l) => l.id === id);
  const pick = (id: string) => { if (!locked) set({ id }); };

  switch (step.kind) {
    case 'pick-supply': {
      const opts = step.options.map((id) => label(id)).filter((l): l is DrugLabelData => Boolean(l));
      const chosen = ui.id ? label(ui.id) : undefined;
      return (
        <div className="mk-case-body">
          <ChoiceGrid name={step.title} value={ui.id} onChange={pick} columns={cols(opts.length)}
            options={opts.map((l) => ({ id: l.id, label: supplyName(l), content: <MedContainer label={l} size={wide ? 'md' : 'sm'} /> }))} />
          {chosen ? <div className="mk-case-zoom" data-testid="case-zoom"><DrugLabel label={chosen} size="lg" /></div> : null}
        </div>
      );
    }
    case 'pick-syringe':
      return (
        <div className="mk-case-body mk-case-syrs">
          <ChoiceGrid name={step.title} value={ui.id} onChange={pick} columns={2}
            options={step.options.map((id) => {
              const spec = SYRINGE_SPECS[id];
              return { id, label: spec.longName, content: (<span className="mk-case-syr"><Syringe spec={spec} value={0} size="sm" /><span className="mk-case-cap">{spec.name}</span></span>) };
            })} />
        </div>
      );
    case 'draw-dose': {
      const spec = SYRINGE_SPECS[step.syringe];
      const l = label(step.label);
      return (
        <div className="mk-case-body mk-case-draw">
          {l ? <div className="mk-case-drawlabel"><DrugLabel label={l} size={wide ? 'md' : 'sm'} /></div> : null}
          <Syringe spec={spec} value={ui.value} onChange={locked ? undefined : (value) => set({ value })} size={wide ? 'lg' : 'md'} label={spec.longName} />
        </div>
      );
    }
    case 'count-tablets':
      return <CountTablets step={step} ui={ui} set={set} onHold={onHold} locked={locked} label={label(step.label)} wide={wide} />;
    case 'pick-patient': {
      const opts = step.options.map((id) => patients.find((p) => p.id === id)).filter((p): p is PatientBand => Boolean(p));
      return (
        <div className="mk-case-body">
          <ChoiceGrid name={step.title} value={ui.id} onChange={pick} columns={2}
            options={opts.map((p) => ({ id: p.id, label: patientName(p), content: <Wristband patient={p} size={wide ? 'md' : 'sm'} /> }))} />
        </div>
      );
    }
    case 'pick-time':
      return (
        <div className="mk-case-body">
          <ChoiceGrid name={step.title} value={ui.id} onChange={pick} columns={cols(step.clocks.length)}
            options={step.clocks.map((c) => ({ id: c.id, label: clockName(c), content: <Clock time={c} size={wide ? 'md' : 'sm'} /> }))} />
        </div>
      );
    case 'pick-site':
      return (
        <div className="mk-case-body mk-case-site">
          <BodyMap view={step.view} selected={ui.site} onSelect={locked ? undefined : (site) => set({ site })} />
        </div>
      );
    case 'pick-choice':
      return (
        <div className="mk-case-body">
          <ChoiceGrid name={step.title} value={ui.id} onChange={pick} columns={2}
            options={step.options.map((o) => ({ id: o.id, label: o.text, content: <span className="mk-case-text">{o.text}</span> }))} />
        </div>
      );
    case 'check-label': {
      const l = label(step.label);
      const field = ui.verdict && ui.verdict !== 'match' ? ui.verdict : null;
      return (
        <div className="mk-case-body mk-case-check">
          <p className="mk-case-caption">{checkCaption(step.check, step.moment)}</p>
          {l ? <DrugLabel label={l} size="lg" pickable={!locked} picked={field} onPick={(f) => { if (!locked) set({ verdict: f }); }} /> : null}
          <button type="button" className="mk-case-btn" aria-pressed={ui.verdict === 'match'} onClick={() => { if (!locked) set({ verdict: 'match' }); }} data-testid="case-match">
            Everything matches
          </button>
        </div>
      );
    }
  }
}

function CountTablets({ step, ui, set, onHold, locked, label, wide }: { step: Extract<CaseStep, { kind: 'count-tablets' }>; ui: StepUi; set: StepBodyProps['set']; onHold: () => void; locked: boolean; label?: DrugLabelData; wide: boolean }) {
  const [refused, setRefused] = useState(false);
  return (
    <div className="mk-case-body mk-case-tray">
      {label ? <div className="mk-case-drawlabel"><DrugLabel label={label} size={wide ? 'md' : 'sm'} /></div> : null}
      <PillTray pill={step.pill} splittable={step.splittable} halves={ui.halves} locked={locked}
        onChange={(halves) => { if (!locked) { setRefused(false); set({ halves }); } }}
        onSplitRefused={() => setRefused(true)} />
      {refused ? <Feedback tone="info" testId="case-split-refused">{step.splitRefused}</Feedback> : null}
      <button type="button" className="mk-case-btn" onClick={onHold} disabled={locked} data-testid="case-hold">{step.holdText}</button>
    </div>
  );
}
