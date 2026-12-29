import { describe, expect, it } from 'vitest';
import { LIMITS, parseDiagram } from '../../src/islands/diagram';
import { TEMPLATES, templateById } from '../../src/islands/diagramtemplates';

describe('templates', () => {
  it('lists the six starting points in the approved order', () => {
    expect(TEMPLATES.map((t) => t.name)).toEqual(['Blank', 'Concept map', 'Flowchart', 'Cause-and-effect chain', 'Compare two things', 'Care plan boxes']);
    expect(templateById('flowchart')?.name).toBe('Flowchart');
    expect(templateById('nope')).toBeUndefined();
  });

  it.each(TEMPLATES.map((t) => [t.id, t] as const))('%s is a valid, empty structure', (_id, t) => {
    const d = t.diagram();
    // Valid: nothing is dropped when it is read back as untrusted data.
    expect(parseDiagram(JSON.parse(JSON.stringify(d)))).toEqual(d);
    expect(d.shapes.length).toBeLessThanOrEqual(LIMITS.shapes);
    // Empty: no words anywhere (the student writes their own; the tool never supplies content).
    for (const s of d.shapes) {
      expect(s.text).toBe('');
      expect((s.cells ?? []).every((c) => c === '')).toBe(true);
    }
    // Every link joins two different shapes of the template.
    const ids = new Set(d.shapes.map((s) => s.id));
    for (const l of d.links) { expect(ids.has(l.from)).toBe(true); expect(ids.has(l.to)).toBe(true); expect(l.from).not.toBe(l.to); }
  });

  it('gives each template the shapes its card shows', () => {
    const count = (id: string) => templateById(id)!.diagram().shapes.length;
    expect(count('blank')).toBe(0);
    expect(count('concept-map')).toBe(5);
    expect(count('flowchart')).toBe(4);
    expect(count('cause-and-effect')).toBe(4);
    expect(count('compare')).toBe(1);
    expect(templateById('compare')!.diagram().shapes[0]).toMatchObject({ kind: 'table', cols: 3, rows: 4 });
    expect(count('care-plan')).toBe(4);
  });

  it('makes a fresh copy each time, so editing one never changes the next', () => {
    const t = templateById('flowchart')!;
    const a = t.diagram();
    a.shapes[0]!.text = 'changed';
    expect(t.diagram().shapes[0]!.text).toBe('');
  });
});
