/** Program the pump: key the rate into a pump's keypad, then work out the drops per minute for the same order by gravity. */
import { useState } from 'react';
import { checkPump, dropsText, pumpKey, pumpWorked, rateText, type PumpProblem, type PumpVerdict } from '../lib/math-board/problems';
import { readScript } from '../lib/math-board/speech';
import { buildSeed } from '../lib/math-board/seed';
import ScratchBoard from './ScratchBoard';
import { Art, Feedback, Icon, Lab, OrderCard, Rich } from './ScratchBoardParts';
import { useRounding } from './mathrounding';
import type { ActivityProps } from './mathnav';
import { useRecordAnswer } from './mathadaptive';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '.'] as const;
const KEY_NAMES: Record<string, string> = { C: 'clear', '.': 'decimal point' };

function DripCloseup() {
  return (
    <svg className="mb-drip-svg" viewBox="0 0 200 150" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="mb-drip-g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" className="mb-drip-ga" /><stop offset="1" className="mb-drip-gb" /></linearGradient>
      </defs>
      <rect className="mb-drip-line" x="28" y="0" width="4" height="22" />
      <rect className="mb-drip-glass" x="10.75" y="22.75" width="38.5" height="70.5" rx="9" fill="url(#mb-drip-g)" />
      <path className="mb-drip-water" d="M11.5 70h37v14a8 8 0 0 1-8 8h-21a8 8 0 0 1-8-8z" />
      <path className="mb-drip-drop" d="M28.5 31c0 0-4.5 5.5-4.5 8a4.5 4.5 0 0 0 9 0c0-2.5-4.5-8-4.5-8z" />
      <rect className="mb-drip-line" x="28" y="94" width="4" height="56" />
      <rect className="mb-drip-clamp" x="12.75" y="108.75" width="34.5" height="28.5" rx="6" />
      <circle className="mb-drip-knob" cx="39" cy="123" r="9" />
      <line className="mb-drip-lead" x1="58" x2="84" y1="56.5" y2="56.5" />
      <text className="mb-drip-txt" x="90" y="60" fontSize="12.5">drip chamber</text>
      <line className="mb-drip-lead" x1="56" x2="84" y1="123.5" y2="123.5" />
      <text className="mb-drip-txt" x="90" y="127" fontSize="12.5">roller clamp</text>
    </svg>
  );
}

export default function ScratchBoardPump({ problem: p, nav, worked }: ActivityProps<PumpProblem>) {
  const rounding = useRounding();
  const [rate, setRate] = useState(worked ? rateText(p, rounding.settings) : '');
  const [gtt, setGtt] = useState(worked ? dropsText(p, rounding.settings) : '');
  const [running, setRunning] = useState(false);
  const [verdict, setVerdict] = useState<PumpVerdict>('idle');
  const edit = (fn: () => void) => { fn(); setVerdict('idle'); };
  const record = useRecordAnswer(nav, 'pump', p.id);
  const check = () => {
    const result = checkPump(p, { rate, gtt }, rounding.settings);
    setVerdict(result);
    if (result !== 'idle') record(result === 'right');
  };
  // A changed rounding setting changes the right answer, so an earlier verdict no longer holds: clear it.
  const roundingUi = { ...rounding, set: (u: Parameters<typeof rounding.set>[0], m: Parameters<typeof rounding.set>[1]) => { rounding.set(u, m); if (!worked) setVerdict('idle'); } };
  const reveal = worked || verdict === 'right';
  const time = `${p.hours}:00`;
  const speech = readScript({ text: p.order.map((r) => r.v).join('. ') });
  const n = { ...p.notes, ...pumpWorked(p, rounding.settings) };

  return (
    <ScratchBoard
      activity="pump"
      {...nav}
      kicker={p.kicker}
      trail={p.trail}
      speech={speech}
      seed={buildSeed('pump', p.scratch)}
      rounding={roundingUi}
      primary={{ label: 'check both answers', icon: 'check', onClick: check }}
    >
      <OrderCard rows={p.order} />
      <div className="mb-two">
        <div className="mb-sunkbox" data-testid="pump-panel">
          <div className="mb-sunkbox-h"><strong>on a pump</strong><span>{n.pump}</span></div>
          <div className="mb-pumprow">
            <div className="mb-screen" aria-label="pump screen" role="group">
              <Lab>{running ? 'CHANNEL A · RUNNING' : 'CHANNEL A · PRIMARY'}</Lab>
              <div>
                <Lab>RATE</Lab>
                <div className="mb-screen-rate" data-testid="pump-rate">{rate || '0'}<small> mL/hr</small></div>
              </div>
              <div className="mb-screen-foot">
                <div><Lab>VTBI</Lab><div>{p.volume} mL</div></div>
                <div><Lab>TIME</Lab><div>{time} h</div></div>
              </div>
            </div>
            <div className="mb-pad3" role="group" aria-label="pump keypad">
              {KEYS.map((k) => (
                <button key={k} type="button" className="mb-pkey" aria-label={KEY_NAMES[k] ?? k} onClick={() => edit(() => setRate((r) => pumpKey(r, k)))} data-testid={`pump-key-${k}`}>{k}</button>
              ))}
              <button type="button" className="mb-pgo" aria-label="start the infusion" aria-pressed={running} onClick={() => setRunning(true)}><Icon name="play" size={18} sw={2} /></button>
              <button type="button" className="mb-pkey" aria-label="pause" onClick={() => setRunning(false)}><Icon name="pause" size={18} sw={2} /></button>
            </div>
          </div>
          {reveal ? (
            <>
              <p className="mb-pmono">{n.mathLine}</p>
              <p className="mb-ppara">pumps run in mL/hr, so this is the number you key in. the volume to be infused (VTBI) is the whole {p.volume.toLocaleString('en-US')} mL.</p>
              <p className="mb-pcheck"><Icon name="check" size={16} sw={2.4} />{n.checkLine}</p>
            </>
          ) : (
            <p className="mb-ppara">key the rate the pump needs, in mL/hr ({p.volume.toLocaleString('en-US')} mL over {p.hours} hours).</p>
          )}
        </div>
        <div className="mb-sunkbox">
          <div className="mb-sunkbox-h"><strong>by gravity</strong><span>{n.gravity}</span></div>
          <div className="mb-grav"><Art name="ivbag" h={150} /><div className="mb-drip"><DripCloseup /></div></div>
          <p className="mb-ppara">count drops, turn the roller clamp</p>
          {reveal ? <p className="mb-pmono">{n.gttLine}</p> : null}
          <p className="mb-ppara">{n.drop}</p>
          <div className="mb-gtt">
            <label htmlFor="mb-gtt">your answer</label>
            <input id="mb-gtt" className="mb-answer" inputMode="decimal" autoComplete="off" value={gtt} data-ok={verdict === 'right' ? 'true' : verdict === 'idle' ? undefined : 'false'} onChange={(e) => edit(() => setGtt(e.target.value))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); check(); } }} data-testid="pump-gtt" />
            <span>gtt/min</span>
          </div>
          {reveal ? <p className="mb-clockline"><Icon name="clock" size={16} sw={2} />{n.bedside}</p> : null}
        </div>
      </div>
      {verdict === 'right' ? <div className="mb-mt-16"><Feedback tone="good" testId="pump-feedback"><Rich text={n.feedRight} /></Feedback></div> : null}
      {verdict === 'rate' || verdict === 'gtt' || verdict === 'both' ? (
        <div className="mb-mt-16"><Feedback tone="bad" testId="pump-feedback"><strong>not yet.</strong> {verdict === 'rate' ? 'the pump rate is not right: divide the volume by the hours.' : verdict === 'gtt' ? 'the drops per minute are not right: rate × drop factor ÷ 60 minutes, rounded the way your settings say.' : 'neither answer is right yet: start with mL/hr (volume ÷ hours), then work out the drops.'}</Feedback></div>
      ) : null}
    </ScratchBoard>
  );
}
