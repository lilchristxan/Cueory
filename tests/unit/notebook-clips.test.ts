import { describe, expect, it } from 'vitest';
import { courseForPath, defaultDestination, isLabPath } from '../../src/islands/notebook/clipdestination';
import { appendClip, cleanText, clipBlocks, insertClip, isClippableImage, type Clip } from '../../src/islands/notebook/clips';
import { addPage, LAB_COURSE_ID } from '../../src/islands/notebook/pages';

const text: Clip = { kind: 'text', text: 'Heart rate\n\nnormal range', sourceTitle: 'Lesson 1 cards', sourcePath: '/learn/study-skills/cards' };
const image: Clip = { kind: 'image', src: '/img/a.png', alt: 'Heart', sourceTitle: 'Lesson', sourcePath: '/learn/x' };

describe('clip destination routing', () => {
  it('sends anatomy lab content to the lab notebook', () => {
    expect(courseForPath('/anatomy')).toBe(LAB_COURSE_ID);
    expect(courseForPath('/preview/anatomy-lab')).toBe(LAB_COURSE_ID);
    expect(isLabPath('/anatomyx')).toBe(false);
  });
  it('sends med-surg to Med-surg I and everything else to Fundamentals', () => {
    expect(courseForPath('/learn/medsurg/cardiac')).toBe('med-surg-1');
    expect(courseForPath('/learn/study-skills/cards')).toBe('fundamentals');
  });
  it('picks the open page of that notebook, else its last page, else a new page', () => {
    const a = addPage([], { courseId: 'fundamentals', title: 'A' });
    const b = addPage(a.pages, { courseId: 'fundamentals', title: 'B' });
    expect(defaultDestination('/learn/x', b.pages)).toEqual({ courseId: 'fundamentals', pageId: b.page.id });
    expect(defaultDestination('/learn/x', b.pages, a.page.id)).toEqual({ courseId: 'fundamentals', pageId: a.page.id });
    expect(defaultDestination('/anatomy', b.pages, a.page.id)).toEqual({ courseId: LAB_COURSE_ID, pageId: 'new' });
  });
});

describe('clip insertion', () => {
  it('cleans text and splits paragraphs', () => {
    expect(cleanText('  a  b \r\n\r\n\r\n\r\nc ')).toBe('a b\n\nc');
    const blocks = clipBlocks(text);
    expect(blocks[0]!.type).toBe('blockquote');
    expect(blocks[0]!.content).toHaveLength(2);
    expect(JSON.stringify(blocks[1])).toContain('/learn/study-skills/cards');
  });
  it('an image clip carries a source link', () => {
    const blocks = clipBlocks(image);
    expect(blocks[0]).toEqual({ type: 'image', attrs: { src: '/img/a.png', alt: 'Heart' } });
    expect(JSON.stringify(blocks[1])).toContain('"href":"/learn/x"');
  });
  it('only same-site pictures and paths are clipped', () => {
    expect(isClippableImage('/a.png', 'https://cueory.app')).toBe(true);
    expect(isClippableImage('https://evil.test/a.png', 'https://cueory.app')).toBe(false);
    expect(isClippableImage('data:image/png;base64,AAAA', 'https://cueory.app')).toBe(false);
    const bad = clipBlocks({ ...text, sourcePath: '//evil.test' });
    expect(JSON.stringify(bad[1])).toContain('"href":"/"');
  });
  it('appends after existing content and replaces a blank page', () => {
    const blank = appendClip(null, text);
    expect(blank.content![0]!.type).toBe('blockquote');
    const more = appendClip(blank, image);
    expect(more.content!.filter((n) => n.type === 'image')).toHaveLength(1);
    expect(more.content![0]!.type).toBe('blockquote');
  });
  it('inserts on a chosen page or makes a new one', () => {
    const base = addPage([], { courseId: 'fundamentals', title: 'A' });
    const onPage = insertClip(base.pages, { courseId: 'fundamentals', pageId: base.page.id }, text);
    expect(onPage.pages).toHaveLength(1);
    expect(onPage.page.doc?.content?.[0]?.type).toBe('blockquote');
    const fresh = insertClip(base.pages, { courseId: LAB_COURSE_ID, pageId: 'new' }, text);
    expect(fresh.pages).toHaveLength(2);
    expect(fresh.page.courseId).toBe(LAB_COURSE_ID);
    expect(fresh.page.title).toBe('Heart rate');
  });
});
