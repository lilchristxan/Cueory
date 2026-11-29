/** Worksheet A on screen: each problem has a box for the student's answer and a check button that reveals that item's setup and answer. */
import { useState } from 'react';
import { pickWorksheetAnswer, WORKSHEET_ANSWERS_URL } from '../math/worksheet-answers';

export interface WorksheetItem { prompt: string; unit?: string }
interface Revealed { setup: string; answer: string }

function Item({ item, index, label }: { item: WorksheetItem; index: number; label: string }) {
  const [revealed, setRevealed] = useState<Revealed | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const id = `ws-${index}`;
  async function check() {
    setFailed(false);
    setLoading(true);
    try {
      // The answers load now, not with the page, and never from a bundled script: a drafts-closed build serves an empty list.
      const response = await fetch(WORKSHEET_ANSWERS_URL, { credentials: 'same-origin' });
      const found = response.ok ? pickWorksheetAnswer(await response.json(), index) : undefined;
      if (found) setRevealed(found); else setFailed(true);
    } catch { setFailed(true); } finally { setLoading(false); }
  }
  return (
    <li className="mc-problem">
      <b>{label}</b>
      <span>{item.prompt}</span>
      <div className="mc-problem-answer mc-check" data-print-hidden>
        <label htmlFor={id}>your answer{item.unit ? ` (${item.unit})` : ''}</label>
        <input id={id} type="text" className="mc-check-input" autoComplete="off" />
        <button type="button" className="mc-solid mc-solid-sm" onClick={check} aria-describedby={`${id}-result`}>check my work</button>
      </div>
      <div id={`${id}-result`} className="mc-check-result" aria-live="polite">
        {loading && <p role="status">loading the setup…</p>}
        {failed && <p role="alert">couldn't load the setup. try again.</p>}
        {revealed && <p data-testid="worksheet-revealed"><span>setup: {revealed.setup}</span> <strong>answer: {revealed.answer}</strong></p>}
      </div>
      <span className="mc-problem-answer mc-print-only">answer: ________{item.unit ? ` ${item.unit}` : ''}</span>
    </li>
  );
}

export default function WorksheetChecks({ problems, bonus }: { problems: WorksheetItem[]; bonus: WorksheetItem }) {
  return (
    <ol className="mc-problems" data-testid="worksheet-problems">
      {problems.map((problem, index) => <Item key={index} item={problem} index={index} label={`${index + 1}.`} />)}
      <Item item={bonus} index={problems.length} label="★" />
    </ol>
  );
}
