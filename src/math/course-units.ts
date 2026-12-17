/**
 * The unit list of the med math course page, built at build time from the course sample and the practice sample: one unit
 * per module, and one skill per practice activity of that module whose answers are saved (RECORDED_ACTIVITIES). Ids,
 * names and links only, never question text or answers. Plain data in, plain data out, so it is unit tested.
 */
import type { MathModule } from './course-schema';
import type { MasteryUnit } from './mastery';

export interface CourseUnit extends MasteryUnit {
  number: string;
  name: string;
  blurb: string;
  lessons: number;
  href: string;
  skills: { activity: string; label: string; href: string }[];
}

export interface PracticeSample {
  pages: readonly { module: string; activity: string }[];
  activities: Readonly<Record<string, { name: string }>>;
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function courseUnits(
  modules: readonly MathModule[], samples: PracticeSample, lessonOf: Readonly<Record<string, string>>, recorded: readonly string[],
  /** The order the practice tiles show the activities in. */
  order: readonly string[],
): CourseUnit[] {
  const rank = (activity: string) => { const at = order.indexOf(activity); return at < 0 ? order.length : at; };
  return modules.map((module) => {
    const offered = [...new Set(samples.pages.filter((page) => page.module === module.id).map((page) => page.activity))]
      .filter((activity) => recorded.includes(activity) && samples.activities[activity])
      .sort((a, b) => rank(a) - rank(b));
    return {
      id: module.id,
      number: module.number,
      name: module.name,
      blurb: module.blurb,
      lessons: module.lessons.length,
      lesson: lessonOf[module.id] ?? '',
      href: `/learn/math/${module.id}`,
      skills: offered.map((activity) => ({
        activity, label: capital(samples.activities[activity]!.name), href: `/learn/math/${module.id}/practice/${activity}`,
      })),
    };
  });
}
