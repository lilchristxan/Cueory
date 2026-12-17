/**
 * Crosswalk from the site's Draft 4 lessons to question-bank lessons (ids only; no question text lives here).
 * The bank imports each lesson as a concept whose slug is the lowercase bank lesson id (PR #1364), so a mapped lesson
 * links to /learn/questions?concept=<slug>. Matching: same id and same title = high; same id with a different title = low
 * (needs Christian's check). Retired ids and pointer rows have no bank lesson and stay unmatched.
 */
export type CrosswalkConfidence = 'high' | 'low';
export interface CrosswalkEntry { lessonId: string; bankId: string; confidence: CrosswalkConfidence }

export const BANK_CROSSWALK: readonly CrosswalkEntry[] = [
  { lessonId: 'M00-L01', bankId: 'M00-L01', confidence: 'high' },
  { lessonId: 'M00-L02', bankId: 'M00-L02', confidence: 'high' },
  { lessonId: 'M00-L03', bankId: 'M00-L03', confidence: 'high' },
  { lessonId: 'M00-L04', bankId: 'M00-L04', confidence: 'high' },
  { lessonId: 'M00-L05', bankId: 'M00-L05', confidence: 'high' },
  { lessonId: 'M00-L06', bankId: 'M00-L06', confidence: 'high' },
  { lessonId: 'M00-L07', bankId: 'M00-L07', confidence: 'high' },
  { lessonId: 'M01-L01', bankId: 'M01-L01', confidence: 'high' },
  { lessonId: 'M01-L02', bankId: 'M01-L02', confidence: 'high' },
  { lessonId: 'M01-L03', bankId: 'M01-L03', confidence: 'high' },
  { lessonId: 'M01-L04', bankId: 'M01-L04', confidence: 'high' },
  { lessonId: 'M01-L05', bankId: 'M01-L05', confidence: 'high' },
  { lessonId: 'M01-L06', bankId: 'M01-L06', confidence: 'high' },
  { lessonId: 'M02-L01', bankId: 'M02-L01', confidence: 'high' },
  { lessonId: 'M02-L02', bankId: 'M02-L02', confidence: 'high' },
  { lessonId: 'M02-L03', bankId: 'M02-L03', confidence: 'high' },
  { lessonId: 'M02-L04', bankId: 'M02-L04', confidence: 'high' },
  { lessonId: 'M02-L05', bankId: 'M02-L05', confidence: 'high' },
  { lessonId: 'M02-L06', bankId: 'M02-L06', confidence: 'high' },
  { lessonId: 'M03-L01', bankId: 'M03-L01', confidence: 'high' },
  { lessonId: 'M03-L02', bankId: 'M03-L02', confidence: 'high' },
  { lessonId: 'M03-L03', bankId: 'M03-L03', confidence: 'high' },
  { lessonId: 'M03-L04', bankId: 'M03-L04', confidence: 'high' },
  { lessonId: 'M03-L05', bankId: 'M03-L05', confidence: 'high' },
  { lessonId: 'M03-L06', bankId: 'M03-L06', confidence: 'high' },
  { lessonId: 'M03-L07', bankId: 'M03-L07', confidence: 'high' },
  { lessonId: 'M03-L09', bankId: 'M03-L09', confidence: 'high' },
  { lessonId: 'M04-L01', bankId: 'M04-L01', confidence: 'high' },
  { lessonId: 'M04-L02', bankId: 'M04-L02', confidence: 'high' },
  { lessonId: 'M04-L03', bankId: 'M04-L03', confidence: 'high' },
  { lessonId: 'M04-L04', bankId: 'M04-L04', confidence: 'high' },
  { lessonId: 'M04-L05', bankId: 'M04-L05', confidence: 'high' },
  { lessonId: 'M04-L06', bankId: 'M04-L06', confidence: 'high' },
  { lessonId: 'M04-L07', bankId: 'M04-L07', confidence: 'high' },
  { lessonId: 'M05-L01', bankId: 'M05-L01', confidence: 'high' },
  { lessonId: 'M05-L02', bankId: 'M05-L02', confidence: 'high' },
  { lessonId: 'M05-L03', bankId: 'M05-L03', confidence: 'high' },
  { lessonId: 'M05-L04', bankId: 'M05-L04', confidence: 'high' },
  { lessonId: 'M05-L05', bankId: 'M05-L05', confidence: 'high' },
  { lessonId: 'M05-L06', bankId: 'M05-L06', confidence: 'high' },
  { lessonId: 'M05-L07', bankId: 'M05-L07', confidence: 'high' },
  { lessonId: 'M06-L01', bankId: 'M06-L01', confidence: 'high' },
  { lessonId: 'M06-L02', bankId: 'M06-L02', confidence: 'high' },
  { lessonId: 'M06-L03', bankId: 'M06-L03', confidence: 'high' },
  { lessonId: 'M06-L04', bankId: 'M06-L04', confidence: 'low' },
  { lessonId: 'M06-L05', bankId: 'M06-L05', confidence: 'high' },
  { lessonId: 'M06-L06', bankId: 'M06-L06', confidence: 'high' },
  { lessonId: 'M07-L01', bankId: 'M07-L01', confidence: 'high' },
  { lessonId: 'M07-L02', bankId: 'M07-L02', confidence: 'high' },
  { lessonId: 'M07-L03', bankId: 'M07-L03', confidence: 'high' },
  { lessonId: 'M07-L04', bankId: 'M07-L04', confidence: 'high' },
  { lessonId: 'M07-L05', bankId: 'M07-L05', confidence: 'high' },
  { lessonId: 'M07-L06', bankId: 'M07-L06', confidence: 'high' },
  { lessonId: 'M07-L07', bankId: 'M07-L07', confidence: 'high' },
  { lessonId: 'M08-L01', bankId: 'M08-L01', confidence: 'high' },
  { lessonId: 'M08-L02', bankId: 'M08-L02', confidence: 'high' },
  { lessonId: 'M08-L03', bankId: 'M08-L03', confidence: 'high' },
  { lessonId: 'M08-L04', bankId: 'M08-L04', confidence: 'high' },
  { lessonId: 'M08-L05', bankId: 'M08-L05', confidence: 'high' },
  { lessonId: 'M08-L06', bankId: 'M08-L06', confidence: 'high' },
  { lessonId: 'M08-L07', bankId: 'M08-L07', confidence: 'high' },
  { lessonId: 'M09-L01', bankId: 'M09-L01', confidence: 'high' },
  { lessonId: 'M09-L02', bankId: 'M09-L02', confidence: 'high' },
  { lessonId: 'M09-L03', bankId: 'M09-L03', confidence: 'high' },
  { lessonId: 'M09-L04', bankId: 'M09-L04', confidence: 'high' },
  { lessonId: 'M09-L05', bankId: 'M09-L05', confidence: 'high' },
  { lessonId: 'M09-L06', bankId: 'M09-L06', confidence: 'high' },
  { lessonId: 'M09-L07', bankId: 'M09-L07', confidence: 'high' },
  { lessonId: 'M10-L01', bankId: 'M10-L01', confidence: 'high' },
  { lessonId: 'M10-L02', bankId: 'M10-L02', confidence: 'high' },
  { lessonId: 'M10-L03', bankId: 'M10-L03', confidence: 'high' },
  { lessonId: 'M10-L04', bankId: 'M10-L04', confidence: 'high' },
  { lessonId: 'M10-L05', bankId: 'M10-L05', confidence: 'high' },
  { lessonId: 'M10-L06', bankId: 'M10-L06', confidence: 'high' },
  { lessonId: 'M10-L07', bankId: 'M10-L07', confidence: 'high' },
  { lessonId: 'M11-L01', bankId: 'M11-L01', confidence: 'high' },
  { lessonId: 'M11-L02', bankId: 'M11-L02', confidence: 'high' },
  { lessonId: 'M11-L03', bankId: 'M11-L03', confidence: 'high' },
  { lessonId: 'M11-L04', bankId: 'M11-L04', confidence: 'high' },
  { lessonId: 'M11-L05', bankId: 'M11-L05', confidence: 'high' },
  { lessonId: 'M11-L06', bankId: 'M11-L06', confidence: 'high' },
  { lessonId: 'M11-L07', bankId: 'M11-L07', confidence: 'high' },
  { lessonId: 'M12-L01', bankId: 'M12-L01', confidence: 'high' },
  { lessonId: 'M12-L02', bankId: 'M12-L02', confidence: 'high' },
  { lessonId: 'M12-L03', bankId: 'M12-L03', confidence: 'high' },
  { lessonId: 'M12-L04', bankId: 'M12-L04', confidence: 'high' },
  { lessonId: 'M12-L05', bankId: 'M12-L05', confidence: 'high' },
  { lessonId: 'M12-L06', bankId: 'M12-L06', confidence: 'high' },
  { lessonId: 'M12-L07', bankId: 'M12-L07', confidence: 'high' },
  { lessonId: 'M13-L01', bankId: 'M13-L01', confidence: 'high' },
  { lessonId: 'M13-L02', bankId: 'M13-L02', confidence: 'high' },
  { lessonId: 'M13-L04', bankId: 'M13-L04', confidence: 'high' },
  { lessonId: 'M13-L05', bankId: 'M13-L05', confidence: 'high' },
  { lessonId: 'M13-L06', bankId: 'M13-L06', confidence: 'high' },
  { lessonId: 'M13-L07', bankId: 'M13-L07', confidence: 'high' },
  { lessonId: 'M14-L01', bankId: 'M14-L01', confidence: 'high' },
  { lessonId: 'M14-L02', bankId: 'M14-L02', confidence: 'high' },
  { lessonId: 'M14-L03', bankId: 'M14-L03', confidence: 'high' },
  { lessonId: 'M14-L04', bankId: 'M14-L04', confidence: 'high' },
  { lessonId: 'M14-L05', bankId: 'M14-L05', confidence: 'high' },
  { lessonId: 'M14-L06', bankId: 'M14-L06', confidence: 'high' },
  { lessonId: 'M14-L07', bankId: 'M14-L07', confidence: 'high' },
  { lessonId: 'M15-L01', bankId: 'M15-L01', confidence: 'high' },
  { lessonId: 'M15-L02', bankId: 'M15-L02', confidence: 'high' },
  { lessonId: 'M15-L03', bankId: 'M15-L03', confidence: 'high' },
  { lessonId: 'M15-L04', bankId: 'M15-L04', confidence: 'high' },
  { lessonId: 'M15-L05', bankId: 'M15-L05', confidence: 'high' },
  { lessonId: 'M15-L06', bankId: 'M15-L06', confidence: 'high' },
  { lessonId: 'M15-L07', bankId: 'M15-L07', confidence: 'high' },
  { lessonId: 'M16-L01', bankId: 'M16-L01', confidence: 'high' },
  { lessonId: 'M16-L02', bankId: 'M16-L02', confidence: 'high' },
  { lessonId: 'M16-L03', bankId: 'M16-L03', confidence: 'high' },
  { lessonId: 'M16-L04', bankId: 'M16-L04', confidence: 'high' },
  { lessonId: 'M16-L05', bankId: 'M16-L05', confidence: 'high' },
  { lessonId: 'M16-L06', bankId: 'M16-L06', confidence: 'high' },
  { lessonId: 'M16-L07', bankId: 'M16-L07', confidence: 'high' },
  { lessonId: 'M17-L01', bankId: 'M17-L01', confidence: 'high' },
  { lessonId: 'M17-L02', bankId: 'M17-L02', confidence: 'high' },
  { lessonId: 'M17-L03', bankId: 'M17-L03', confidence: 'high' },
  { lessonId: 'M17-L04', bankId: 'M17-L04', confidence: 'high' },
  { lessonId: 'M17-L05', bankId: 'M17-L05', confidence: 'high' },
  { lessonId: 'M17-L06', bankId: 'M17-L06', confidence: 'high' },
  { lessonId: 'M17-L07', bankId: 'M17-L07', confidence: 'high' },
];

/** Site lessons with no bank lesson, listed so nothing is guessed silently. */
export const UNMATCHED_LESSONS: readonly { lessonId: string; reason: string }[] = [
  { lessonId: 'M03-L08', reason: 'pointer to the Med Math course; the bank holds it as MM1 to MM4' },
  { lessonId: 'M06-L07', reason: 'retired alias of M06-L04' },
  { lessonId: 'M13-L03', reason: 'retired alias of M13-L07' },
];

export function questionSlug(bankId: string): string { return bankId.toLowerCase(); }
export function questionsHref(bankId: string): string { return `/learn/questions?concept=${encodeURIComponent(questionSlug(bankId))}`; }

/** Mapped bank lessons for the lessons of one unit, in the unit's order. */
export function practiceLinksForUnit(unit: { topics: readonly { lessons: readonly { lesson_id: string; title: string }[] }[] }): { title: string; href: string; confidence: CrosswalkConfidence }[] {
  const byLesson = new Map(BANK_CROSSWALK.map((entry) => [entry.lessonId, entry]));
  return unit.topics.flatMap((topic) => topic.lessons).flatMap((lesson) => {
    const entry = byLesson.get(lesson.lesson_id);
    return entry ? [{ title: lesson.title, href: questionsHref(entry.bankId), confidence: entry.confidence }] : [];
  });
}

/** The unit's lessons that have a bank lesson, in the unit's order: lowercase lesson id, title and question concept slug. */
export function bankLessonsForUnit(unit: { topics: readonly { lessons: readonly { lesson_id: string; title: string }[] }[] }): { id: string; title: string; slug: string }[] {
  const byLesson = new Map(BANK_CROSSWALK.map((entry) => [entry.lessonId, entry]));
  return unit.topics.flatMap((topic) => topic.lessons).flatMap((lesson) => {
    const entry = byLesson.get(lesson.lesson_id);
    return entry ? [{ id: lesson.lesson_id.toLowerCase(), title: lesson.title, slug: questionSlug(entry.bankId) }] : [];
  });
}
