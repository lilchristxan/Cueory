/**
 * The pre-test card near the top of the med math course page: what it does and how long it is, with one button. Once a
 * pre-test has been taken on this device it becomes one line of results and "Retake" (src/math/pretest.ts). Rendered
 * only where the course samples may show (mathSamplesShown()).
 */
import { useMemo } from 'react';
import '../styles/math-pretest.css';
import { pretestResult, type PretestUnit } from '../math/pretest';
import { useAdaptiveRecord } from './mathprogress';

export const PRETEST_HREF = '/learn/math/pretest';

export default function MathPretestCard({ units, count }: { units: PretestUnit[]; count: number }) {
  const record = useAdaptiveRecord();
  const result = useMemo(() => pretestResult(units, record), [units, record]);
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  return (
    <section className="mc-panel pt-card" aria-labelledby="pt-card-title" data-testid="pretest-card" data-taken={result.taken ? 'true' : 'false'}>
      <div className="pt-card-text">
        <h2 id="pt-card-title" className="pt-card-title">Pre-test</h2>
        <p className="pt-card-line" data-testid="pretest-line">
          {result.taken
            ? `${plural(result.passed, 'module', 'modules')} you can skip, ${plural(result.gaps, 'gap', 'gaps')} to work on.`
            : `Find out what you already know and where your gaps are. About ${count} questions.`}
        </p>
      </div>
      <a className="mc-solid" href={PRETEST_HREF} data-testid={result.taken ? 'pretest-retake' : 'pretest-start'}>{result.taken ? 'Retake' : 'Start pre-test'}</a>
    </section>
  );
}
