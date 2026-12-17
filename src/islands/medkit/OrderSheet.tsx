import type { ReactElement } from 'react';
import type { CaseOrder, PatientBand } from '../../lib/medkit/types';
import { siteWords } from '../../lib/medkit/time';

interface Row {
  k: string;
  v: string;
}

function Rows({ rows }: { rows: Row[] }): ReactElement {
  return (
    <dl className="mk-chart-rows">
      {rows.map((r) => (
        <div className="mk-chart-row" key={r.k}>
          <dt>{r.k}</dt>
          <dd>{r.v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function OrderSheet({ order, patient, now, testId }: { order: CaseOrder; patient: PatientBand; now: string; testId?: string }): ReactElement {
  const primary: Row[] = [
    { k: 'Medication', v: order.drug },
    { k: 'Dose', v: order.doseText },
    { k: 'Route', v: order.route },
  ];
  if (order.site) primary.push({ k: 'Site', v: siteWords(order.site) });
  primary.push({ k: 'Frequency', v: order.frequency });
  const secondary: Row[] = [
    { k: 'Indication', v: order.indication },
    { k: 'Prescriber', v: order.prescriber },
  ];
  const allergies = patient.allergies.join(', ');
  return (
    <section className="mk-chart" aria-label="Chart" data-testid={testId}>
      <header className="mk-chart-head">
        <div className="mk-chart-who">
          <span className="mk-chart-name">{patient.name}</span>
          <span className="mk-chart-ids">
            <span>DOB {patient.dob}</span>
            <span>MRN {patient.mrn}</span>
            {patient.room ? <span>Room {patient.room}</span> : null}
          </span>
        </div>
        <span className="mk-chart-allergy" data-none={allergies ? undefined : 'true'}>
          {allergies ? `Allergy: ${allergies}` : 'No allergies listed'}
        </span>
      </header>
      <div className="mk-chart-order">
        <div className="mk-chart-bar">
          <span className="mk-chart-tag">Active order</span>
          <span className="mk-chart-times">
            <span className="mk-chart-due">Due {order.scheduled}</span>
            <span className="mk-chart-now">Now {now}</span>
          </span>
        </div>
        <Rows rows={primary} />
        <div className="mk-chart-wide">
          <Rows rows={secondary} />
        </div>
        <details className="mk-chart-more">
          <summary>More</summary>
          <Rows rows={secondary} />
        </details>
      </div>
    </section>
  );
}
