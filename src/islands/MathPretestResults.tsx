/**
 * The pre-test results screen: per module, its score and whether it is complete and skippable (18 of 20), then each skill
 * with its status in words and a shape, and two ways on: the first gap and back to the course. It reads the same record the course page reads (src/math/pretest.ts).
 */
import { useEffect, useRef } from 'react';
import '../styles/math-course.css';
import '../styles/math-pretest.css';
import { MATH_HOME } from '../math/adaptive';
import { nextGap, PRETEST_PASS, PRETEST_PER_MODULE, pretestResult, usedSampleItems, type PretestStatus, type PretestUnit } from '../math/pretest';
import type { AdaptiveRecord } from '../scripts/adaptivestore';
import { SkipIcon, StatusIcon } from './PretestIcons';

export const STATUS_TEXT: Readonly<Record<PretestStatus, string>> = Object.freeze({
  known: 'Right',
  gap: 'Gap — start here',
  'not-tested': 'Not tested',
});

export default function MathPretestResults({ units, record, saved = true }: { units: readonly PretestUnit[]; record: AdaptiveRecord; saved?: boolean }) {
  const result = pretestResult(units, record);
  const gap = nextGap(units, record);
  const target = gap ? units[gap.unit]!.skills[gap.skill]! : undefined;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  return (
    <div className="mc-page" data-math-page data-testid="pretest-results">
      <div className="mc-wrap">
        <div className="pt-results">
          <p className="mc-label mc-label-accent">Pre-test</p>
          <h1 className="mc-title mc-title-md" ref={heading} tabIndex={-1}>Your results</h1>
          <p className="mc-lede-sm mc-lede" data-testid="pretest-summary">
            {result.passed} {result.passed === 1 ? 'module' : 'modules'} you can skip, {result.gaps} {result.gaps === 1 ? 'gap' : 'gaps'} to work on{result.untested > 0 ? `, ${result.untested} not tested` : ''}.
          </p>
          {result.short > 0 && <p className="pt-note" data-testid="pretest-short-note">A module can be skipped once it has {PRETEST_PER_MODULE} pre-test questions.</p>}
          {usedSampleItems(record) && <p className="pt-note" data-testid="pretest-sample-note">These are sample questions, so results are a preview.</p>}
          {!saved && <p className="pt-note" role="status" data-testid="pretest-unsaved">Your browser didn't save these results, so they won't show on the course page.</p>}
          <div className="pt-actions">
            {target && <a className="mc-solid" href={target.href} data-testid="pretest-first-gap">Start with my first gap</a>}
            <a className="pt-back" href={MATH_HOME} data-testid="pretest-back">Back to course</a>
          </div>
          <ol className="pt-units">
            {result.units.map(({ unit, skills, score }) => (
              <li key={unit.id} className="pt-unit" data-module={unit.id} data-passed={score.passed ? 'true' : 'false'}>
                <h2 className="pt-unit-name"><span className="mc-num">{unit.number}</span> {unit.name}</h2>
                {score.asked > 0 && <p className="pt-unit-score" data-testid="module-score">{score.right} of {score.asked} right</p>}
                {score.passed && <p className="pt-unit-verdict" data-testid="module-passed"><SkipIcon />Module complete — you can skip it</p>}
                {score.full && !score.passed && <p className="pt-unit-verdict" data-testid="module-below">{PRETEST_PASS} of {PRETEST_PER_MODULE} needed to skip this module</p>}
                {!score.passed && <ul className="pt-skills">
                  {skills.map(({ skill, status }) => (
                    <li key={skill.activity}>
                      <a className="pt-skill" href={skill.href} data-skill={skill.activity} data-status={status}>
                        <StatusIcon status={status} />
                        <span className="pt-skill-text">
                          <span className="pt-skill-name">{skill.label}</span>
                          <span className="pt-skill-status">{STATUS_TEXT[status]}</span>
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}
