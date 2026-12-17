import { describe, expect, it } from 'vitest';
import { parseDrawioXml, toDrawioXml } from '../../src/islands/diagramdrawio';
import type { Diagram } from '../../src/islands/diagram';

describe('diagramdrawio', () => {
  it('round-trips shapes, links, swatches, dashed styles, and arrow heads', () => {
    const diagram: Diagram = {
      shapes: [
        { id: 's1', kind: 'box', x: 100, y: 120, w: 176, h: 64, text: 'Start & <Check>', swatch: 'walnut' },
        { id: 's2', kind: 'diamond', x: 340, y: 100, w: 200, h: 136, text: 'Decision', swatch: 'bronze', dashed: true },
        { id: 's3', kind: 'circle', x: 600, y: 120, w: 96, h: 96, text: 'Done', swatch: 'copper' },
      ],
      links: [
        { id: 'l1', from: 's1', to: 's2', head: 'filled', route: 'auto', swatch: 'walnut' },
        { id: 'l2', from: 's2', to: 's3', head: 'open', route: 'straight', dashed: true },
      ],
    };

    const xml = toDrawioXml(diagram);
    expect(xml).toContain('<mxfile');
    expect(xml).toContain('Start &amp; &lt;Check&gt;');

    const parsed = parseDrawioXml(xml);
    expect('diagram' in parsed).toBe(true);
    if (!('diagram' in parsed)) return;

    expect(parsed.diagram.shapes).toHaveLength(3);
    expect(parsed.diagram.shapes[0]).toMatchObject({
      kind: 'box', x: 100, y: 120, w: 176, h: 64, text: 'Start & <Check>', swatch: 'walnut',
    });
    expect(parsed.diagram.shapes[1]).toMatchObject({
      kind: 'diamond', dashed: true, swatch: 'bronze',
    });
    expect(parsed.diagram.shapes[2]).toMatchObject({
      kind: 'circle', text: 'Done', swatch: 'copper',
    });

    expect(parsed.diagram.links).toHaveLength(2);
    expect(parsed.diagram.links[0]).toMatchObject({ from: 's1', to: 's2', head: 'filled', route: 'auto' });
    expect(parsed.diagram.links[1]).toMatchObject({ from: 's2', to: 's3', head: 'open', route: 'straight', dashed: true });
  });

  it('rejects empty, invalid XML, cut-off XML, compressed diagrams, and oversized files', () => {
    expect(parseDrawioXml('')).toEqual({ error: 'That file is empty.' });
    expect(parseDrawioXml('<not-closed')).toEqual({ error: 'Could not read that .drawio file: invalid XML.' });
    expect(parseDrawioXml('<mxfile><diagram><mxGraphModel><root><mxCell id="1"')).toEqual({
      error: 'Could not read that .drawio file: invalid XML.',
    });
    expect(parseDrawioXml('<mxfile><diagram>eJzTy</diagram></mxfile>')).toEqual({
      error: 'Compressed .drawio files are not supported. In draw.io, uncheck Compressed in File > Properties and save again.',
    });
    expect(parseDrawioXml('x'.repeat(2 * 1024 * 1024 + 1))).toEqual({
      error: 'That .drawio file is too large (max 2 MB).',
    });
  });

  it('drops edges whose source or target is missing and strips HTML tags', () => {
    const xml = `<mxfile><diagram><mxGraphModel><root>
      <mxCell id="0"/><mxCell id="1" parent="0"/>
      <mxCell id="a" value="&lt;b&gt;Hello&lt;/b&gt; world" style="rounded=1;html=1;" vertex="1" parent="1">
        <mxGeometry x="10" y="20" width="120" height="50" as="geometry"/>
      </mxCell>
      <mxCell id="e1" style="endArrow=none;" edge="1" parent="1" source="a" target="missing">
        <mxGeometry relative="1" as="geometry"/>
      </mxCell>
    </root></mxGraphModel></diagram></mxfile>`;

    const parsed = parseDrawioXml(xml);
    expect('diagram' in parsed).toBe(true);
    if (!('diagram' in parsed)) return;
    expect(parsed.diagram.shapes).toHaveLength(1);
    expect(parsed.diagram.shapes[0]).toMatchObject({ kind: 'rounded', text: 'Hello world' });
    expect(parsed.diagram.links).toHaveLength(0);
  });
});
