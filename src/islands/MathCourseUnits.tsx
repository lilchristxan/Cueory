/**
 * The unit list of the med math course page: a jump list, the skill-level legend and one card per unit with a square for
 * each practice skill. Every level comes from the answers saved on this device (src/math/mastery.ts); until the browser
 * has been read, and for a student with no answers, every skill shows "not started". Rendered only where the course
 * samples may show (mathSamplesShown()).
 */
import { useMemo } from 'react';
import type { CourseUnit } from '../math/course-units';
import { courseMastery, MASTERY_LEVELS, MASTERY_MEANS, MASTERY_NAMES, type MasteryLevel } from '../math/mastery';
import { skillStatus } from '../math/pretest';
import '../styles/math-pretest.css';
import { SkipIcon } from './PretestIcons';
import { useAdaptiveRecord } from './mathprogress';

/** The filled share of the square, in 24-unit steps, so each level has its own shape and not only its own color. */
const FILL: Readonly<Record<MasteryLevel, number>> = { 'not-started': 0, attempted: 6, familiar: 12, proficient: 18, mastered: 24 };

export function LevelSquare({ level }: { level: MasteryLevel }) {
  const height = FILL[level];
  return (
    <svg className="mc-sq" width="28" height="28" viewBox="0 0 28 28" aria-hidden="true" focusable="false" data-level={level}>
      <rect className="mc-sq-box" x="1" y="1" width="26" height="26" rx="4" fill="none" strokeWidth="2" />
      {height > 0 && <rect className="mc-sq-fill" x="3" y={27 - height - 2} width="22" height={height} rx={level === 'mastered' ? 2 : 0} />}
      {level === 'mastered' && <path className="mc-sq-check" d="M8.5 14.5l4 4 7-8" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}

export default function MathCourseUnits({ units }: { units: CourseUnit[] }) {
  const record = useAdaptiveRecord();
  const course = useMemo(() => courseMastery(units, record), [units, record]);
  return (
    <div className="mc-course-body" data-testid="math-units">
      <nav className="mc-jump" aria-label="Jump to a unit">
        <ol>
          {units.map((unit, index) => {
            const mastery = course.units[index]!;
            return (
              <li key={unit.id}>
                <a href={`#unit-${unit.id}`} data-jump={unit.id}>
                  <span className="mc-jump-num">{unit.number}</span>
                  <span className="mc-jump-name">{unit.name}</span>
                  <span className="mc-jump-meta">{mastery.proficient} of {unit.skills.length}</span>
                </a>
              </li>
            );
          })}
        </ol>
      </nav>
      <div className="mc-course-main">
        <section className="mc-legend-block" aria-labelledby="mc-legend-title" data-testid="math-legend">
          <h2 id="mc-legend-title" className="mc-label">Skill levels</h2>
          <ul className="mc-legend">
            {MASTERY_LEVELS.map((level) => (
              <li key={level}>
                <LevelSquare level={level} />
                <span><strong>{MASTERY_NAMES[level]}</strong><span className="mc-legend-means">{MASTERY_MEANS[level]}</span></span>
              </li>
            ))}
          </ul>
        </section>
        <h2 className="mc-vh">Units</h2>
        <ol className="mc-units" data-testid="math-modules">
          {units.map((unit, index) => {
            const mastery = course.units[index]!;
            return (
              <li key={unit.id} id={`unit-${unit.id}`} className="mc-unit" data-module={unit.id}>
                <div className="mc-unit-head">
                  <span className="mc-num">{unit.number}</span>
                  <h3 className="mc-unit-name"><a href={unit.href}>{unit.name}</a></h3>
                </div>
                <p className="mc-unit-blurb">{unit.blurb}</p>
                <p className="mc-unit-meta">{unit.lessons} lessons · {mastery.proficient} of {unit.skills.length} skills proficient</p>
                {unit.skills.length > 0 && (
                  <ul className="mc-skill-row" aria-label={`Skills in ${unit.name}`}>
                    {unit.skills.map((skill, s) => {
                      const level = mastery.levels[s]!;
                      // "Can skip" is the pre-test's recommendation, kept apart from the mastery level above: it never changes it.
                      const canSkip = skillStatus(record, unit.lesson, skill.activity) === 'known';
                      return (
                        <li key={skill.activity}>
                          <a className="mc-skill-sq" href={skill.href} data-skill={skill.activity} data-level={level} aria-label={`${skill.label}, ${MASTERY_NAMES[level]}${canSkip ? ', can skip' : ''}`}>
                            <LevelSquare level={level} />
                            <span>{skill.label}</span>
                            {canSkip && <span className="mc-skip-tag" data-testid="can-skip"><SkipIcon />Can skip</span>}
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
          <li className="mc-unit mc-unit-soon" data-testid="math-quizzes-soon">
            <p className="mc-unit-name">Unit quizzes, unit tests and the course challenge</p>
            <span className="mc-soon-tag">Coming soon</span>
          </li>
        </ol>
      </div>
    </div>
  );
}
