import { describe, expect, it } from 'vitest';
import { courseProgressText, summarizeCourse, type CourseLesson } from '../../src/scripts/courseprogress';
import { emptyProgress, type Progress } from '../../src/scripts/progress';

const lesson = (name: string, over: Partial<CourseLesson> = {}): CourseLesson => ({
  name, href: '/learn/' + name, held: false, deckId: name + '-deck', cardIds: ['a', 'b', 'c', 'd'], ...over,
});
const saved = (decks: Progress['decks']): Progress => ({ ...emptyProgress(), decks });

describe('summarizeCourse', () => {
  it('is 0% and continues at the first open lesson with nothing saved', () => {
    const summary = summarizeCourse([lesson('one'), lesson('two')], undefined);
    expect(summary).toMatchObject({ studied: 0, total: 8, percent: 0, continueLesson: { name: 'one', href: '/learn/one' } });
    expect(courseProgressText(summary)).toBe('0% of open lesson cards studied on this device');
  });

  it('counts know and learning cards and moves past a fully studied lesson', () => {
    const progress = saved({ 'one-deck': { know: ['a', 'b'], learning: ['c', 'd'], starred: [] } });
    const summary = summarizeCourse([lesson('one'), lesson('two')], progress);
    expect(summary).toMatchObject({ studied: 4, total: 8, percent: 50, continueLesson: { name: 'two' } });
  });

  it('ignores unknown card ids and held lessons', () => {
    const progress = saved({ 'two-deck': { know: ['a', 'zzz'], learning: [], starred: [] } });
    const summary = summarizeCourse([lesson('one', { held: true }), lesson('two')], progress);
    expect(summary).toMatchObject({ studied: 1, total: 4, percent: 25, continueLesson: { name: 'two' } });
  });

  it('links the first open lesson when everything is studied', () => {
    const all = { know: ['a', 'b', 'c', 'd'], learning: [], starred: [] };
    const summary = summarizeCourse([lesson('one'), lesson('two')], saved({ 'one-deck': all, 'two-deck': all }));
    expect(summary).toMatchObject({ percent: 100, continueLesson: { name: 'one' } });
  });

  it('handles lessons without decks, and no open lessons', () => {
    const noDeck = lesson('plain', { deckId: undefined, cardIds: [] });
    expect(summarizeCourse([noDeck], undefined)).toMatchObject({ total: 0, percent: 0, continueLesson: { name: 'plain' } });
    expect(summarizeCourse([lesson('x', { held: true })], undefined).continueLesson).toBeUndefined();
  });

  it('rounds down so a partly studied course never reads as 100%', () => {
    const progress = saved({ 'one-deck': { know: ['a', 'b', 'c'], learning: [], starred: [] } });
    expect(summarizeCourse([lesson('one')], progress).percent).toBe(75);
    const big = lesson('big', { cardIds: Array.from({ length: 300 }, (_, i) => 'c' + i) });
    const nearly = saved({ 'big-deck': { know: big.cardIds.slice(0, 299), learning: [], starred: [] } });
    expect(summarizeCourse([big], nearly).percent).toBe(99);
  });
});
