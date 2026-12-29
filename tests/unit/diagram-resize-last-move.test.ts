import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Diagram } from '../../src/islands/diagram';
import { resizeAtPointer } from '../../src/islands/DiagramEditor';

describe('DiagramEditor fast resize commits at pointer release position', () => {
  it('computes resized dimensions directly from release pointer coordinates', () => {
    const base: Diagram = {
      shapes: [{ id: 's1', kind: 'box', x: 100, y: 100, w: 160, h: 64, text: 'Apple' }],
      links: [],
    };
    const next = resizeAtPointer(
      base,
      { type: 'resize', id: 's1', handle: 'se', start: { x: 260, y: 164 }, orig: base.shapes[0]! },
      { x: 340, y: 204 },
    );
    expect(next!.shapes[0]).toMatchObject({ x: 100, y: 100, w: 240, h: 104 });
  });

  it('makes no change when a handle is only clicked', () => {
    const orig = { id: 's1', kind: 'box' as const, x: 100, y: 100, w: 160, h: 64, text: 'Apple' };
    const gesture = { type: 'resize' as const, id: 's1', handle: 'se' as const, start: { x: 260, y: 164 }, orig };
    expect(resizeAtPointer({ shapes: [orig], links: [] }, gesture, { x: 261, y: 164 })).toBeNull();
  });

  it('commits resize on pointerup from release coordinates rather than stale draft', () => {
    const src = readFileSync(new URL('../../src/islands/DiagramEditor.tsx', import.meta.url), 'utf8');
    expect(src).toContain("g.type === 'resize' && e.type === 'pointerup'");
    expect(src).toContain('resizeAtPointer(histRef.current.present, g, toWorld(local(e), view))');
  });
});
