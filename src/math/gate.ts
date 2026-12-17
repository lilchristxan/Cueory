/**
 * The nursing math course ships labeled sample content (content/samples/math-course/course.json): sample progress, a
 * sample scorecard, a planning board and practice problems held for nurse review. None of it may read as a student's own
 * on the live build. Where drafts may show (staging, previews, local and test builds) every page stays as it is; the live
 * build shows the course and module structure only, with no state, and holds the rest behind coming-soon lines. This is
 * the same fail-closed gate as worksheet.astro (draftsAllowed in src/islands/anatomylab.ts).
 */
import { draftsAllowed } from '../islands/anatomylab';
import { draftBuildEnv } from '../lessons/draftgate';

/** Does this build show the sample progress, scorecard, planning board and practice links? */
export function mathSamplesShown(source: Record<string, string | undefined> = process.env): boolean {
  return draftsAllowed(draftBuildEnv(source));
}
