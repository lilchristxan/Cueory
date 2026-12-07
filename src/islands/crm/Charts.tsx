import { useState } from 'react';
import { describeSeries, formatDay, formatFull } from './interpret';
import type { Point, TableView } from './view';

const W = 360;
const H = 140;
const PAD_L = 8;
const PAD_R = 8;
const PAD_T = 12;
const PAD_B = 28;

/** Where a point sits in the chart box. Pure, exported for tests. */
export function plot(points: readonly Point[]): Array<{ x: number; y: number }> {
  if (points.length === 0) return [];
  const max = Math.max(1, ...points.map((p) => p.value));
  const innerW = W - PAD_L - PAD_R;
  const innerH = H - PAD_T - PAD_B;
  return points.map((p, i) => ({
    x: PAD_L + (points.length === 1 ? innerW / 2 : (i / (points.length - 1)) * innerW),
    y: PAD_T + innerH - (p.value / max) * innerH,
  }));
}

/** A small decorative trend line under a number; the number and the full chart carry the data. */
export function Spark({ points }: { points: readonly Point[] }) {
  const xy = plot(points);
  if (xy.length < 2) return null;
  const d = xy.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="crm-spark" aria-hidden="true" focusable="false">
      <path d={`${d} L${xy[xy.length - 1].x.toFixed(1)} ${H - PAD_B} L${xy[0].x.toFixed(1)} ${H - PAD_B} Z`} className="crm-area" />
      <path d={d} className="crm-stroke" />
    </svg>
  );
}

/**
 * A line chart drawn as inline SVG in token colours. It is never the only way to read the numbers: the chart's accessible
 * description names the total and the busiest day, and "show the numbers" opens the same data as a table.
 */
export function LineChart({ id, label, noun, points }: { id: string; label: string; noun: string; points: Point[] }) {
  const [showTable, setShowTable] = useState(false);
  if (points.length === 0) return <p className="crm-soft">No daily numbers for this period yet.</p>;
  const xy = plot(points);
  const d = xy.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const area = `${d} L${xy[xy.length - 1].x.toFixed(1)} ${H - PAD_B} L${xy[0].x.toFixed(1)} ${H - PAD_B} Z`;
  const last = xy[xy.length - 1];
  const max = Math.max(...points.map((p) => p.value));
  const summary = describeSeries(points, noun);
  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${W} ${H}`} className="crm-chart" role="img" aria-labelledby={`${id}-t ${id}-d`} focusable="false">
        <title id={`${id}-t`}>{label}, {points.length} days</title>
        <desc id={`${id}-d`}>{summary}</desc>
        <line x1={PAD_L} x2={W - PAD_R} y1={H - PAD_B} y2={H - PAD_B} className="crm-axis" />
        <path d={area} className="crm-area" />
        <path d={d} className="crm-stroke" />
        <circle cx={last.x} cy={last.y} r={4} className="crm-dot" />
        <text x={PAD_L} y={H - 8} className="crm-axis-text">{formatDay(points[0].date)}</text>
        <text x={W - PAD_R} y={H - 8} textAnchor="end" className="crm-axis-text">{formatDay(points[points.length - 1].date)}</text>
        <text x={W - PAD_R} y={PAD_T - 2} textAnchor="end" className="crm-axis-text">top {formatFull(max)}</text>
      </svg>
      <details className="print:hidden" onToggle={(e) => setShowTable(e.currentTarget.open)}>
        <summary className="crm-link">Show the numbers</summary>
        {showTable && <div role="region" aria-label={`${label}: daily numbers`} tabIndex={0} className="crm-table-wrap">
          <table className="crm-table">
            <caption className="sr-only">{label} by day</caption>
            <thead><tr><th scope="col">Day</th><th scope="col">{noun}</th></tr></thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.date}><th scope="row">{formatDay(p.date)}</th><td>{formatFull(p.value)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>}
      </details>
    </figure>
  );
}

/** A group table: label, count and share in words, with a bar drawn under the label. The bar repeats the numbers; it never carries them. */
export function GroupTable({ view }: { view: TableView }) {
  return (
    <section aria-labelledby={`${view.id}-h`} className="min-w-0">
      <h2 id={`${view.id}-h`} className="crm-section-title">{view.title}</h2>
      {view.rows.length === 0 ? (
        <p className="crm-soft mt-2">{view.empty}</p>
      ) : (
        <table className="crm-table mt-2 table-fixed print:table-auto">
          <caption className="crm-soft pb-2 text-left">{view.caption}</caption>
          <thead>
            <tr>
              <th scope="col">{view.labelHeading ?? 'group'}</th>
              {view.columns
                ? view.columns.map((c) => <th key={c} scope="col" className="w-20">{c}</th>)
                : <>
                    <th scope="col" className="w-28 print:w-auto">{view.valueHeading}</th>
                    {view.rows.some((r) => r.share) && <th scope="col" className="w-20 print:w-auto">share</th>}
                  </>}
            </tr>
          </thead>
          <tbody>
            {view.rows.map((r) => (
              <tr key={r.label} className="align-top">
                <th scope="row">
                  <span className="break-words">{r.label}</span>
                  {r.fraction > 0 && <svg viewBox="0 0 100 4" preserveAspectRatio="none" className="crm-group-bar" aria-hidden="true" focusable="false">
                    <rect x={0} y={0} width={100} height={4} className="track" />
                    <rect x={0} y={0} width={Math.max(1, Math.round(r.fraction * 100))} height={4} className="fill" />
                  </svg>}
                </th>
                {r.cells
                  ? r.cells.map((c, i) => <td key={view.columns?.[i] ?? i} className="tabular-nums">{c}</td>)
                  : <>
                      <td className="tabular-nums">{r.value}</td>
                      {r.share && <td className="tabular-nums">{r.share}</td>}
                    </>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
