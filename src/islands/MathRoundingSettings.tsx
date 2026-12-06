/** The course's rounding settings, on the course page (/learn/math). Questions read the saved choices; the question screen shows nothing about rounding. */
import { useEffect, useState } from 'react';
import { ROUNDING_ROWS, type RoundMode, type RoundUnit } from '../lib/math-board/rounding';
import { useRounding } from './mathrounding';

export default function MathRoundingSettings() {
  const rounding = useRounding();
  const [open, setOpen] = useState(false);
  // /learn/math#rounding opens the settings. While closed, the controls are not in the page at all (nothing to tab to or clip).
  useEffect(() => { if (window.location.hash === '#rounding') setOpen(true); }, []);
  return (
    <section className="mc-panel mc-rounding" id="rounding" aria-labelledby="rounding-title" data-testid="math-rounding">
      <h2 className="mc-rounding-title" id="rounding-title">
        <button type="button" className="mc-rounding-sum" aria-expanded={open} aria-controls="rounding-body" onClick={() => setOpen((v) => !v)}>Rounding settings</button>
      </h2>
      {open ? (
        <div className="mc-rounding-body" id="rounding-body">
          {ROUNDING_ROWS.map((row) => (
            <label className="mc-rounding-row" key={row.unit}>
              <span>{row.label}</span>
              <select className="mc-rounding-select" value={rounding.settings[row.unit]} onChange={(e) => rounding.set(row.unit as RoundUnit, e.target.value as RoundMode)} data-testid={`round-${row.unit}`}>
                {row.options.map((o) => (<option key={o.mode} value={o.mode}>{o.label}</option>))}
              </select>
            </label>
          ))}
          <p className="mc-rounding-note">set to this course&apos;s defaults. your instructor&apos;s rule wins.</p>
        </div>
      ) : null}
    </section>
  );
}
