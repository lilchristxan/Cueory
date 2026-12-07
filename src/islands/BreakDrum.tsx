import { useEffect, useRef, useState } from 'react';
import type { BreakIdea } from './breakideas';
import { landingAngle, panelStep, pickIndex, radiusInPanels, setVars } from './breakdrum';

const SPIN_MS = 3600;
/** Public sample text only. The drum picks at random; nothing is saved or sent. */
export default function BreakDrum({ ideas }: { ideas: readonly BreakIdea[] }) {
  const count = ideas.length;
  const drum = useRef<HTMLDivElement>(null);
  const panels = useRef<(HTMLLIElement | null)[]>([]);
  const angle = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const [ready, setReady] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<BreakIdea | null>(null);
  const [announce, setAnnounce] = useState('');

  useEffect(() => {
    setReady(true);
        setVars(drum.current, { '--brk-step': panelStep(count), '--brk-radius': radiusInPanels(count), '--brk-angle': 0 });
    panels.current.forEach((el, i) => setVars(el, { '--brk-i': i }));
    return () => window.clearTimeout(timer.current);
  }, [count]);

  const finish = (idea: BreakIdea) => {
    window.clearTimeout(timer.current);
    setSpinning(false);
    setResult(idea);
    setAnnounce(`your break idea: ${idea.text}`);
  };

  const spin = () => {
    if (spinning || count === 0) return;
    const index = pickIndex(count);
    const idea = ideas[index]!;
    setResult(null);
    setAnnounce('');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    angle.current = landingAngle(angle.current, index, count, reduced ? 0 : 4);
    setVars(drum.current, { '--brk-angle': angle.current });
    if (reduced) { finish(idea); return; }
    setSpinning(true);
    timer.current = window.setTimeout(() => finish(idea), SPIN_MS + 200);
  };

  return <section className="brk" aria-labelledby="break-drum-heading" data-spinning={spinning ? 'true' : 'false'}>
    <h2 id="break-drum-heading" className="sr-only">Spin for a break idea</h2>
    <div className="brk-frame">
      <a href="/" className="brk-logo" aria-label="Cueory home">
        <img src="/brand/v1/logo-full-dark-480.png" srcSet="/brand/v1/logo-full-dark-480.png 480w, /brand/v1/logo-full-dark-960.png 960w, /brand/v1/logo-full-dark-1440.png 1440w" sizes="clamp(7.5rem, 7.44vw + 5.8rem, 12.5rem)" width={960} height={303} alt="" aria-hidden="true" loading="lazy" decoding="async" draggable={false} />
      </a>
      <a href="/" className="brk-back" aria-label="Back">
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path d="M15 5 8 12l7 7" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" /></svg>
      </a>
      <span className="brk-pointer" aria-hidden="true" />
      <div className="brk-viewport" aria-hidden="true">
        <div className="brk-drum" ref={drum} data-spinning={spinning ? 'true' : 'false'} data-testid="break-drum">
          <ul className="brk-panels">
            {ideas.map((idea, i) => <li key={idea.id} className="brk-panel" data-landed={result?.id === idea.id ? 'true' : 'false'} ref={el => { panels.current[i] = el; }}>
              <span>{idea.text}</span>
            </li>)}
          </ul>
        </div>
      </div>
    </div>
    <button type="button" className="brk-spin" disabled={!ready || spinning || count === 0} onClick={spin}>Spin</button>
    <p className="sr-only" role="status" aria-atomic="true" data-testid="break-drum-live">{announce}</p>
  </section>;
}
