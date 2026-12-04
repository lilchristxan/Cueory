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

/**
 * A line chart drawn as inline SVG in token colours. It is never the only way to read the numbers: the sentence under
 * it names the total and the busiest day, and "show the numbers" opens the same data as a table.
 */
export function LineChart({ id, label, noun, points }: { id: string; label: string; noun: string; points: Point[] }) {
  const [showTable, setShowTable] = useState(false);
  if (points.length === 0) return <p className="text-ink-soft">No daily numbers for this period yet.</p>;
  const xy = plot(points);
  const d = xy.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const last = xy[xy.length - 1];
  const max = Math.max(...points.map((p) => p.value));
  const summary = describeSeries(points, noun);
  return (
    <figure className="m-0 max-w-xl">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-labelledby={`${id}-t ${id}-d`} focusable="false">
        <title id={`${id}-t`}>{label}, {points.length} days</title>
        <desc id={`${id}-d`}>{summary}</desc>
        <line x1={PAD_L} x2={W - PAD_R} y1={H - PAD_B} y2={H - PAD_B} className="stroke-line" strokeWidth={1} />
        <path d={d} className="fill-none stroke-ink" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={last.x} cy={last.y} r={4} className="fill-ink" />
        <text x={PAD_L} y={H - 8} className="fill-ink-soft text-sm">{formatDay(points[0].date)}</text>
        <text x={W - PAD_R} y={H - 8} textAnchor="end" className="fill-ink-soft text-sm">{formatDay(points[points.length - 1].date)}</text>
        <text x={W - PAD_R} y={PAD_T - 2} textAnchor="end" className="fill-ink-soft text-sm">top {formatFull(max)}</text>
      </svg>
      <figcaption className="mt-2 text-sm text-ink-soft">{summary}</figcaption>
      <details className="mt-2 print:hidden" onToggle={(e) => setShowTable(e.currentTarget.open)}>
        <summary className="flex min-h-11 cursor-pointer items-center text-ink underline underline-offset-4">show the numbers</summary>
        {showTable && <div role="region" aria-label={`${label}: daily numbers`} tabIndex={0} className="max-h-64 max-w-full overflow-auto">
          <table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">{label} by day</caption>
            <thead><tr className="border-b border-line"><th scope="col" className="px-3 py-2 font-medium">day</th><th scope="col" className="px-3 py-2 text-right font-medium">{noun}</th></tr></thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.date} className="border-b border-line"><th scope="row" className="px-3 py-1 text-left font-normal">{formatDay(p.date)}</th><td className="px-3 py-1 text-right">{formatFull(p.value)}</td></tr>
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
      <h2 id={`${view.id}-h`} className="text-lg text-ink">{view.title}</h2>
      {view.rows.length === 0 ? (
        <p className="mt-2 text-ink-soft">{view.empty}</p>
      ) : (
        <table className="mt-2 w-full table-fixed border-collapse print:table-auto text-left text-sm">
          <caption className="pb-2 text-left text-ink-soft">{view.caption}</caption>
          <thead>
            <tr className="border-b border-line">
              <th scope="col" className="py-2 pr-3 font-medium">{view.labelHeading ?? 'group'}</th>
              {view.columns
                ? view.columns.map((c) => <th key={c} scope="col" className="w-20 px-2 py-2 text-right font-medium">{c}</th>)
                : <>
                    <th scope="col" className="w-28 px-3 print:w-auto py-2 text-right font-medium">{view.valueHeading}</th>
                    {view.rows.some((r) => r.share) && <th scope="col" className="w-20 py-2 pl-3 print:w-auto text-right font-medium">share</th>}
                  </>}
            </tr>
          </thead>
          <tbody>
            {view.rows.map((r) => (
              <tr key={r.label} className="border-b border-line align-top">
                <th scope="row" className="py-2 pr-3 text-left font-normal">
                  <span className="break-words">{r.label}</span>
                  {r.fraction > 0 && <svg viewBox="0 0 100 4" preserveAspectRatio="none" className="mt-1 block h-1 w-full" aria-hidden="true" focusable="false">
                    <rect x={0} y={0} width={100} height={4} className="fill-line" />
                    <rect x={0} y={0} width={Math.max(1, Math.round(r.fraction * 100))} height={4} className="fill-ink" />
                  </svg>}
                </th>
                {r.cells
                  ? r.cells.map((c, i) => <td key={view.columns?.[i] ?? i} className="px-2 py-2 text-right tabular-nums">{c}</td>)
                  : <>
                      <td className="px-3 py-2 text-right tabular-nums">{r.value}</td>
                      {r.share && <td className="py-2 pl-3 text-right tabular-nums">{r.share}</td>}
                    </>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
