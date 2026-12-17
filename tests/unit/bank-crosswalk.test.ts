import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BANK_CROSSWALK, UNMATCHED_LESSONS, bankLessonsForUnit, practiceLinksForUnit, questionsHref } from '../../src/lessons/bank-crosswalk';
import { loadCourseCurriculum, loadV4Directory } from '../../src/lessons/curriculum-v4-load';

const bankIds = new Set(readFileSync('docs/curriculum/bank-lesson-ids.txt', 'utf8').split('\n')
  .map((line) => line.trim()).filter((line) => line && !line.startsWith('#')));

describe('bank crosswalk', () => {
  it('maps only to bank ids in the committed list', () => {
    expect(bankIds.size).toBeGreaterThan(100);
    for (const entry of BANK_CROSSWALK) expect(bankIds.has(entry.bankId), entry.bankId).toBe(true);
  });
  it('covers every active site lesson exactly once; the rest are listed as unmatched', () => {
    const { modules, retired } = loadV4Directory();
    const active = modules.flatMap((module) => module.blocks.filter((block) => !block.pointer).map((block) => block.id));
    const mapped = BANK_CROSSWALK.map((entry) => entry.lessonId);
    expect(new Set(mapped).size).toBe(mapped.length);
    expect(active.filter((id) => !mapped.includes(id))).toEqual([]);
    expect(mapped.filter((id) => !active.includes(id))).toEqual([]);
    for (const { lessonId } of UNMATCHED_LESSONS) expect(mapped).not.toContain(lessonId);
    expect(retired).toEqual(expect.arrayContaining(UNMATCHED_LESSONS.map((u) => u.lessonId).filter((id) => retired.includes(id))));
  });
  it('flags the one low-confidence match', () => {
    expect(BANK_CROSSWALK.filter((entry) => entry.confidence === 'low').map((entry) => entry.lessonId)).toEqual(['M06-L04']);
  });
  it('builds lowercase concept links for each unit', () => {
    expect(questionsHref('M05-L02')).toBe('/learn/questions?concept=m05-l02');
    for (const unit of loadCourseCurriculum().units) {
      const links = practiceLinksForUnit(unit);
      expect(links.length, unit.id).toBeGreaterThan(0);
      for (const link of links) expect(link.href).toMatch(/^\/learn\/questions\?concept=m\d{2}-l\d{2}$/);
    }
  });
  it('lists each unit\'s bank lessons with lowercase ids and concept slugs, in the same order as the practice links', () => {
    for (const unit of loadCourseCurriculum().units) {
      const lessons = bankLessonsForUnit(unit);
      expect(lessons.map((lesson) => `/learn/questions?concept=${lesson.slug}`)).toEqual(practiceLinksForUnit(unit).map((link) => link.href));
      for (const lesson of lessons) expect(lesson.id).toBe(lesson.id.toLowerCase());
    }
  });
});
