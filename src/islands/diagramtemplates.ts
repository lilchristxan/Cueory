/**
 * The organizer's starting points. Each one is an empty structure: shapes and links with no words, so a student fills
 * in their own and the tool never puts content (clinical or otherwise) on the page for them. Positions are in canvas
 * pixels; the editor fits the view to them when a template is used.
 */
import type { Diagram, Link, Shape } from './diagram';

export interface Template {
  id: 'blank' | 'concept-map' | 'flowchart' | 'cause-and-effect' | 'compare' | 'care-plan';
  name: string;
  diagram: () => Diagram;
}

const shape = (id: string, kind: Shape['kind'], x: number, y: number, w: number, h: number, more: Partial<Shape> = {}): Shape =>
  ({ id, kind, x, y, w, h, text: '', ...more });
const link = (id: string, from: string, to: string, more: Partial<Link> = {}): Link => ({ id, from, to, head: 'filled', ...more });

export const TEMPLATES: readonly Template[] = [
  { id: 'blank', name: 'Blank', diagram: () => ({ shapes: [], links: [] }) },
  {
    id: 'concept-map', name: 'Concept map',
    diagram: () => ({
      shapes: [
        shape('s1', 'rounded', 400, 260, 200, 80, { swatch: 'bronze' }),
        shape('s2', 'rounded', 120, 100, 176, 64), shape('s3', 'rounded', 704, 100, 176, 64),
        shape('s4', 'rounded', 120, 436, 176, 64), shape('s5', 'rounded', 704, 436, 176, 64),
      ],
      links: ['s2', 's3', 's4', 's5'].map((to, i) => link(`l${i + 1}`, 's1', to, { head: 'none', route: 'straight' })),
    }),
  },
  {
    id: 'flowchart', name: 'Flowchart',
    diagram: () => ({
      shapes: [
        shape('s1', 'terminal', 400, 60, 176, 64),
        shape('s2', 'box', 400, 188, 176, 64),
        shape('s3', 'diamond', 376, 316, 224, 136),
        shape('s4', 'box', 704, 352, 176, 64),
      ],
      links: [link('l1', 's1', 's2'), link('l2', 's2', 's3'), link('l3', 's3', 's4')],
    }),
  },
  {
    id: 'cause-and-effect', name: 'Cause-and-effect chain',
    diagram: () => ({
      shapes: [0, 1, 2, 3].map((i) => shape(`s${i + 1}`, 'rounded', 60 + i * 260, 280, 176, 64)),
      links: [link('l1', 's1', 's2'), link('l2', 's2', 's3'), link('l3', 's3', 's4')],
    }),
  },
  {
    id: 'compare', name: 'Compare two things',
    diagram: () => ({
      shapes: [shape('s1', 'table', 240, 160, 720, 256, { cols: 3, rows: 4, cells: Array.from({ length: 12 }, () => '') })],
      links: [],
    }),
  },
  {
    id: 'care-plan', name: 'Care plan boxes',
    diagram: () => ({
      shapes: [
        shape('s1', 'rounded', 300, 80, 400, 64),
        shape('s2', 'rounded', 124, 300, 224, 200), shape('s3', 'rounded', 388, 300, 224, 200), shape('s4', 'rounded', 652, 300, 224, 200),
      ],
      links: ['s2', 's3', 's4'].map((to, i) => link(`l${i + 1}`, 's1', to, { head: 'none', route: 'straight' })),
    }),
  },
];

export const templateById = (id: string): Template | undefined => TEMPLATES.find((t) => t.id === id);
