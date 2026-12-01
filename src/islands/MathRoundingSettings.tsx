/** The course's rounding settings, on the course page (/learn/math). Questions read the saved choices; the question screen shows nothing about rounding. */
import { ROUNDING_ROWS, type RoundMode, type RoundUnit } from '../lib/math-board/rounding';
import { useRounding } from './mathrounding';

export default function MathRoundingSettings() {
  const rounding = useRounding();
  return (
    <details className="mc-panel mc-rounding" id="rounding" data-testid="math-rounding">
      <summary className="mc-rounding-sum">rounding settings</summary>
      <div className="mc-rounding-body">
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
    </details>
  );
}
