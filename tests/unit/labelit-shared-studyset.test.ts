import { describe, expect, it } from 'vitest';
import { hasLabelItWork, type Sheet } from '../../src/islands/labelit/work';
import type { Shape } from '../../src/islands/labelit/model';

const untouched: Sheet = {
  boardId: 'occ-1', picture: { src: '/images/samples/house.svg', alt: 'House', width: 800, height: 600 }, credit: 'Sample',
  answers: {}, mode: 'all', header: 'House', extra: '',
};
const seed: Shape[] = [{ id: 'm1', kind: 'rect', x: 0.1, y: 0.1, w: 0.2, h: 0.2 }];

describe('Label it asks before an import replaces work', () => {
  it('has nothing to lose on the built-in picture as it opens', () => {
    expect(hasLabelItWork(untouched, seed.map((shape) => ({ ...shape })), untouched, seed)).toBe(false);
  });

  it('has work once a shape, the picture or the words change', () => {
    expect(hasLabelItWork(untouched, [], untouched, seed)).toBe(true);
    expect(hasLabelItWork(untouched, [{ ...seed[0]!, x: 0.5 }], untouched, seed)).toBe(true);
    expect(hasLabelItWork({ ...untouched, header: 'Fruit' }, seed, untouched, seed)).toBe(true);
    expect(hasLabelItWork({ ...untouched, extra: 'Red' }, seed, untouched, seed)).toBe(true);
    expect(hasLabelItWork({ ...untouched, picture: { ...untouched.picture, src: '/images/samples/other.svg' } }, seed, untouched, seed)).toBe(true);
  });
});
