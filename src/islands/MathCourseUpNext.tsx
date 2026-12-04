/**
 * The "Up next" card at the top of the med math course page: one ring (course mastery), the skill to work on next, one
 * meta line and one button. It reads the answers saved on this device (src/math/mastery.ts). With no answers it points at
 * the first skill; with every skill mastered it has no button, because there is nowhere left to go.
 */
import { useMemo } from 'react';
import type { CourseUnit } from '../math/course-units';
import { courseMastery, upNext } from '../math/mastery';
import { ringArc } from '../math/ring';
import { nextGap } from '../math/pretest';
import { useAdaptiveRecord } from './mathprogress';

export default function MathCourseUpNext({ units }: { units: CourseUnit[] }) {
  const record = useAdaptiveRecord();
  const { course, next } = useMemo(() => {
    const mastery = courseMastery(units, record);
    // After a pre-test, the first gap not yet practiced up to proficient comes first; otherwise the usual order.
    return { course: mastery, next: nextGap(units, record) ?? upNext(mastery) };
  }, [units, record]);
  const arc = ringArc(course.percent, 96, 8);
  const unit = next ? units[next.unit]! : undefined;
  const skill = next && unit ? unit.skills[next.skill] : undefined;
  return (
    <section className="mc-panel mc-console" aria-label="Continue where you left off" data-testid="math-continue">
      <span className="mc-ring mc-ring-md">
        <svg width="96" height="96" viewBox="0 0 96 96" role="img" aria-label={`Course mastery: ${course.percent} percent`}>
          <circle className="mc-ring-track" cx="48" cy="48" r={arc.radius} fill="none" strokeWidth="8" />
          <circle className="mc-ring-fill" cx="48" cy="48" r={arc.radius} fill="none" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${arc.dash.toFixed(1)} ${arc.circumference.toFixed(1)}`} transform="rotate(-90 48 48)" />
        </svg>
        <span className="mc-ring-text" aria-hidden="true">{course.percent}%</span>
      </span>
      <div className="mc-console-body">
        <p className="mc-label">{unit && skill ? 'Up next' : 'All done'}</p>
        <p className="mc-console-title">{unit && skill ? `${unit.name}, ${skill.label}` : 'Every skill mastered'}</p>
        <p className="mc-console-sub">Course mastery {course.percent}%</p>
        {skill && next && (
          <div className="mc-console-actions">
            <a className="mc-solid" href={skill.href} data-next={skill.href}>{next.mode === 'start' ? 'Start' : 'Continue'}</a>
          </div>
        )}
      </div>
    </section>
  );
}
