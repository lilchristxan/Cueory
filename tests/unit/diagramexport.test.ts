import { describe, expect, it } from 'vitest';
import { addLink, emptyDiagram, type Diagram } from '../../src/islands/diagram';
import { diagramSvg, esc, exportFileName, exportLayout, exportScale, wrapText, EXPORT_MAX_SIDE, EXPORT_MARGIN, type ExportColours } from '../../src/islands/diagramexport';
import { teaDiagram } from '../../src/islands/diagramsample';

const colours: ExportColours = {
  page: 'PAGE', ink: 'INK', soft: 'SOFT', line: 'LINE', charcoal: 'CHARCOAL', ivory: 'IVORY',
  swatch: { walnut: 'WALNUT', bronze: 'BRONZE', sand: 'SAND', ivory: 'IVORY', copper: 'COPPER', glow: 'GLOW' },
};
const measure = (text: string) => text.length * 8;

describe('wrapText', () => {
  it('breaks on words and keeps short text on one line', () => {
    expect(wrapText('Pour onto tea bag', 1000, measure)).toEqual(['Pour onto tea bag']);
    expect(wrapText('Steep for three minutes', 12 * 8, measure)).toEqual(['Steep for', 'three', 'minutes']);
  });
  it('splits a word that is wider than the line and keeps explicit new lines', () => {
    expect(wrapText('abcdefghij', 4 * 8, measure)).toEqual(['abcd', 'efgh', 'ij']);
    expect(wrapText('one\ntwo', 1000, measure)).toEqual(['one', 'two']);
    expect(wrapText('', 100, measure)).toEqual(['']);
  });
});

describe('diagramSvg', () => {
  it('escapes everything a student types, so text can never become markup', () => {
    let d: Diagram = { shapes: [{ id: 's1', kind: 'box', x: 0, y: 0, w: 176, h: 64, text: '<script>alert("x")</script> & \'q\'' }], links: [] };
    d = { ...d };
    const { svg } = diagramSvg(d, colours, measure);
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;');
    expect(svg).toContain('&amp;');
    expect(esc(`<>&"'`)).toBe('&lt;&gt;&amp;&quot;&apos;');
  });

  it('draws the Making tea example: every shape, every link and the page colour', () => {
    const { svg, layout } = diagramSvg(teaDiagram(), colours, measure);
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain('fill="PAGE"');
    expect((svg.match(/<polygon/g) ?? []).length).toBe(1);
    expect((svg.match(/<g><title>/g) ?? []).length).toBe(13);
    // One line per link plus its arrowhead path.
    expect((svg.match(/stroke="SOFT" stroke-width="2"/g) ?? []).length).toBe(9);
    expect(svg).toContain('Fill the kettle');
    expect(layout.w).toBeGreaterThan(900);
  });

  it('uses dashes for a dashed link and the swatch colour for a coloured one', () => {
    let d: Diagram = { shapes: [
      { id: 'a', kind: 'box', x: 0, y: 0, w: 100, h: 50, text: 'a' }, { id: 'b', kind: 'box', x: 300, y: 0, w: 100, h: 50, text: 'b' },
    ], links: [] };
    d = addLink(d, 'a', 'b')!.diagram;
    d = { ...d, links: [{ ...d.links[0]!, dashed: true, swatch: 'copper' }] };
    const { svg } = diagramSvg(d, colours, measure);
    expect(svg).toContain('stroke="COPPER"');
    expect(svg).toContain('stroke-dasharray="7 6"');
  });

  it('exports an empty diagram as a plain page', () => {
    const { svg } = diagramSvg(emptyDiagram(), colours, measure);
    expect(svg).toContain('fill="PAGE"');
  });
});

describe('size and name', () => {
  it('adds a margin around the diagram and scales to 2x, never past the largest side', () => {
    const l = exportLayout({ shapes: [{ id: 'a', kind: 'box', x: 100, y: 50, w: 200, h: 100, text: '' }], links: [] });
    expect(l).toEqual({ x: 100 - EXPORT_MARGIN, y: 50 - EXPORT_MARGIN, w: 200 + EXPORT_MARGIN * 2, h: 100 + EXPORT_MARGIN * 2 });
    expect(exportScale(l)).toBe(2);
    expect(exportScale({ x: 0, y: 0, w: 20000, h: 100 }) * 20000).toBeLessThanOrEqual(EXPORT_MAX_SIDE);
  });
  it('makes a safe file name from the title', () => {
    expect(exportFileName('Making tea')).toBe('making-tea.png');
    expect(exportFileName('../../Etc/passwd?')).toBe('etc-passwd.png');
    expect(exportFileName('  ')).toBe('organizer-diagram.png');
  });
});
