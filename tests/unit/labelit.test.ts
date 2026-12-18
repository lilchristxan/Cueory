import { describe, expect, it } from 'vitest';
import { parseSet, type LabelSet } from '../../src/islands/labelit';

// Everyday labels on a house drawing; the image path doesn't need to exist.
const house = (): LabelSet =>
  parseSet({
    id: 'house',
    image: { src: '/visuals/house.svg', alt: 'a drawing of a house', width: 800, height: 600, credit: 'cueory, cc by 4.0' },
    labels: [
      { id: 'door', text: 'door', x: 45, y: 70, w: 10, h: 25 },
      { id: 'roof', text: 'roof', x: 20, y: 5, w: 60, h: 20 },
      { id: 'window', text: 'window', x: 15, y: 40, w: 15, h: 15 },
    ],
  });

const withLabels = (labels: unknown[], image: Record<string, unknown> = {}) => ({
  id: 'test',
  image: { src: '/a.svg', alt: 'a', width: 10, height: 10, credit: 'c', ...image },
  labels,
});
const box = { id: 'a', text: 'a', x: 0, y: 0, w: 10, h: 10 };

describe('parseSet', () => {
  it('accepts a good set', () => {
    expect(house().labels).toHaveLength(3);
  });

  it.each([
    ['not an object', null, /must be an object/],
    ['no labels', withLabels([]), /at least one label/],
    ['missing credit', withLabels([box], { credit: '' }), /credit line\. No credit means no image/],
    ['blank credit', withLabels([box], { credit: '   ' }), /credit line/],
    ['missing alt text', withLabels([box], { alt: '' }), /alt text/],
    ['zero image size', withLabels([box], { width: 0 }), /width and height in pixels/],
    ['repeated ids', withLabels([box, { ...box, x: 50 }]), /"a" is used more than once/],
    ['empty text', withLabels([{ ...box, text: ' ' }]), /needs text/],
    ['x below 0', withLabels([{ ...box, x: -1 }]), /x must be a percentage from 0 to 100/],
    ['y above 100', withLabels([{ ...box, y: 101 }]), /y must be a percentage/],
    ['width not a number', withLabels([{ ...box, w: '10' }]), /w must be a percentage/],
    ['zero-size box', withLabels([{ ...box, h: 0 }]), /width and height above 0/],
    ['box past the right edge', withLabels([{ ...box, x: 95, w: 10 }]), /runs past the edge/],
    ['box past the bottom', withLabels([{ ...box, y: 91, h: 10 }]), /runs past the edge/],
  ])('rejects %s', (_name, data, message) => {
    expect(() => parseSet(data)).toThrow(message);
  });

  it('allows a box that ends exactly at the edge, with rounding slack', () => {
    expect(() => parseSet(withLabels([{ ...box, x: 33.33, w: 66.67 }]))).not.toThrow();
  });

  it('keeps only known fields', () => {
    const set = parseSet({ ...withLabels([{ ...box, extra: 'x' }]), note: 'x' });
    expect(set.labels[0]).toEqual(box);
    expect(Object.keys(set)).toEqual(['id', 'image', 'labels']);
  });
});
