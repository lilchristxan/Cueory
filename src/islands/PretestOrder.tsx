/**
 * The order card of a pre-test question (the question in its own shaded rectangle): the order on a chart and, where the
 * item has one, the label of the drug on hand, then the "Find" line, which is the question. "On hand" is not a separate
 * row: it is what the label prints. The practice boards keep their own "Order / On hand / Find" rows.
 *
 * Interim: Christian is still reviewing the paper chart / report sheet / note sheet design. Its segments will replace
 * this chart (src/islands/medkit/OrderSheet.tsx) when that review is done.
 */
import '../styles/medkit/labels.css';
import '../styles/medkit/band.css';
import type { OrderRow, ChartData } from '../lib/math-board/problems';
import type { DrugLabelData } from '../lib/medkit/types';
import { DrugLabel } from './medkit/DrugLabel';
import { OrderSheet } from './medkit/OrderSheet';

export interface PretestOrderProps {
  chart: ChartData;
  label?: DrugLabelData;
  /** The item's own order rows; the one called "Find" is shown as the question. */
  rows: readonly OrderRow[];
}

export default function PretestOrder({ chart, label, rows }: PretestOrderProps) {
  const find = rows.find((row) => row.k === 'Find');
  return (
    <div className="mb-order pt-order" data-testid="pretest-order">
      <div className="pt-order-top">
        <div className="pt-order-chart">
          <OrderSheet order={chart.order} patient={chart.patient} now={chart.now} testId="pretest-chart" />
        </div>
        {label ? <div className="pt-order-label"><DrugLabel label={label} size="sm" testId="pretest-label" /></div> : null}
      </div>
      {find ? (
        <dl className="mb-order-rows pt-order-find">
          <div className="mb-order-row" data-b="true"><dt>{find.k}</dt><dd>{find.v}</dd></div>
        </dl>
      ) : null}
    </div>
  );
}
