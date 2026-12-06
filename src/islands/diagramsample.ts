/**
 * "Making tea": the everyday example in the approved renderings, laid out at 100% on the canvas. It uses no clinical
 * content. Tests and the lesson sample (PR 3) build from it; the editor itself starts blank.
 */
import type { Diagram, Link, Shape } from './diagram';

const s = (id: string, kind: Shape['kind'], x: number, y: number, w: number, h: number, text: string, more: Partial<Shape> = {}): Shape =>
  ({ id, kind, x, y, w, h, text, ...more });
const l = (id: string, from: string, to: string): Link => ({ id, from, to, head: 'filled' });

export const TEA_TITLE = 'Making tea';

export function teaDiagram(): Diagram {
  return {
    shapes: [
      s('title', 'text', 192, 76, 160, 42, 'Making tea', { size: 28, bold: true }),
      s('note', 'note', 1008, 68, 176, 92, 'Loose leaf needs a strainer.'),
      s('fill', 'terminal', 192, 212, 176, 64, 'Fill the kettle'),
      s('boil', 'rounded', 456, 212, 176, 64, 'Boil the water'),
      s('ready', 'diamond', 720, 176, 200, 136, 'Water boiling?'),
      s('pour', 'rounded', 1008, 212, 176, 64, 'Pour onto tea bag'),
      s('wait', 'rounded', 732, 380, 176, 64, 'Wait one minute'),
      s('steep', 'rounded', 1008, 380, 176, 64, 'Steep for three minutes'),
      s('remove', 'rounded', 1008, 548, 176, 64, 'Remove the tea bag'),
      s('milk', 'rounded', 732, 548, 176, 64, 'Add milk or lemon'),
      s('enjoy', 'terminal', 456, 548, 176, 64, 'Enjoy your tea'),
      s('yes', 'text', 852, 216, 32, 16, 'Yes', { size: 14, soft: true, align: 'center' }),
      s('no', 'text', 832, 338, 32, 16, 'No', { size: 14, soft: true }),
    ],
    links: [
      l('l1', 'fill', 'boil'), l('l2', 'boil', 'ready'), l('l3', 'ready', 'pour'), l('l4', 'ready', 'wait'),
      l('l5', 'wait', 'boil'), l('l6', 'pour', 'steep'), l('l7', 'steep', 'remove'), l('l8', 'remove', 'milk'), l('l9', 'milk', 'enjoy'),
    ],
  };
}

/** The phone artboard's Making tea: one column, 160 by 52 shapes (Phone-editor rendering). */
export function teaPhoneDiagram(): Diagram {
  return {
    shapes: [
      s('fill', 'terminal', 115, 58, 160, 52, 'Fill the kettle'),
      s('boil', 'rounded', 115, 158, 160, 52, 'Boil the water'),
      s('ready', 'diamond', 85, 258, 220, 112, 'Water boiling?'),
      s('pour', 'rounded', 115, 418, 160, 52, 'Pour onto tea bag'),
      s('steep', 'rounded', 115, 518, 160, 52, 'Steep for three minutes'),
      s('yes', 'text', 207, 386, 32, 16, 'Yes', { size: 14, soft: true }),
    ],
    links: [l('l1', 'fill', 'boil'), l('l2', 'boil', 'ready'), l('l3', 'ready', 'pour'), l('l4', 'pour', 'steep')],
  };
}

/** The phone Connect artboard: a link from Fill the kettle to Boil the water, and Pour onto tea bag to link to. */
export function teaConnectDiagram(): Diagram {
  return {
    shapes: [
      s('fill', 'terminal', 115, 88, 160, 52, 'Fill the kettle'),
      s('boil', 'rounded', 115, 188, 160, 52, 'Boil the water'),
      s('wait', 'rounded', 232, 320, 140, 52, 'Wait a minute'),
      s('pour', 'rounded', 115, 404, 160, 52, 'Pour onto tea bag'),
    ],
    links: [l('l1', 'fill', 'boil')],
  };
}

export const EXAMPLES: ReadonlyMap<string, () => Diagram> = new Map([
  ['making-tea', teaDiagram],
  ['making-tea-phone', teaPhoneDiagram],
  ['making-tea-connect', teaConnectDiagram],
]);

/** The example named by ?example=, or null. A Map lookup, so names like "constructor" or "__proto__" never match. */
export function exampleFor(name: string | null): Diagram | null {
  const make = name === null ? undefined : EXAMPLES.get(name);
  return make ? make() : null;
}
