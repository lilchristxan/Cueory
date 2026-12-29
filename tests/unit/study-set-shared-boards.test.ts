import { describe, expect, it } from 'vitest';
import { exportFiles } from '../../src/study-set/exporter';
import { readSource, reportFor, typeProblem } from '../../src/study-set/importer';
import { serialize } from '../../src/study-set/json';
import { toolFor } from '../../src/study-set/tools';
import type { LabelBoard } from '../../src/study-set/adapters/labelit';
import type { NamedDiagram } from '../../src/study-set/adapters/diagram';
import type { StudySet } from '../../src/study-set/types';

const NOW = '2026-12-25T00:00:00Z';

const sampleBoard = (header = 'Fruits'): LabelBoard => ({
  id: 'occ-1',
  picture: { src: '/images/samples/house.png', alt: 'Fruit board', width: 800, height: 600, credit: 'Sample' },
  shapes: [
    { id: 'm1', kind: 'rect', x: 0.1, y: 0.1, w: 0.2, h: 0.15 },
    { id: 't1', kind: 'text', x: 0.12, y: 0.12, w: 0.16, h: 0.1, text: 'Apple' },
  ],
  mode: 'all',
  header,
  extra: 'Red and green',
  answers: {},
});

const sampleDiagram = (title = 'Fruit map'): NamedDiagram => ({
  id: 'diag-1',
  title,
  diagram: {
    shapes: [
      { id: 's1', kind: 'box', x: 40, y: 40, w: 160, h: 80, text: 'Apple' },
      { id: 's2', kind: 'rounded', x: 280, y: 40, w: 160, h: 80, text: 'Green' },
    ],
    links: [{ id: 'l1', from: 's1', to: 's2', head: 'filled' }],
  },
});

const mixedSet = (id: string): StudySet => ({
  format: 'cueory-study-set',
  version: 1,
  id,
  title: 'Mixed set',
  description: 'Extra note',
  language: 'en',
  created: NOW,
  updated: NOW,
  author: { name: '', origin: 'user' },
  sample: false,
  scope: { course: '', module: '', objectives: [] },
  tags: [],
  sources: [],
  assets: [],
  items: [
    {
      id: 'card-1',
      kind: 'term',
      status: 'draft',
      tags: [],
      sourceIds: [],
      created: NOW,
      updated: NOW,
      front: 'Red',
      back: 'Apple',
    },
  ],
});

describe('shared study-set window support for label-it and diagram', () => {
  it('registers label-it and diagram as single-board json-only modes in tools.ts', () => {
    const labelIt = toolFor('label-it');
    const diagram = toolFor('diagram');
    expect(labelIt.kind).toBe('occlusion');
    expect(labelIt.singleBoard).toBe(true);
    expect(labelIt.jsonOnly).toBe(true);
    expect(diagram.kind).toBe('diagram');
    expect(diagram.singleBoard).toBe(true);
    expect(diagram.jsonOnly).toBe(true);
  });

  it('exports and re-imports a Label it board through exporter and importer with lastId intact', () => {
    const files = exportFiles('label-it', { boards: [sampleBoard()], lastId: 1 }, { id: 'set-labelit-1', now: NOW });
    expect(files.map((f) => f.id)).toEqual(['json']);
    expect(files[0]!.blocked).toEqual([]);
    expect(files[0]!.text.length).toBeGreaterThan(0);

    const read = readSource({ name: files[0]!.filename, text: files[0]!.text }, 'label-it', { id: 'set-labelit-in', now: NOW });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const report = reportFor(read, 'label-it');
    expect(report.carried).toHaveLength(1);
    expect(report.refused).toEqual([]);

    const native = toolFor('label-it').fromSet(report.set);
    expect(native.boards).toHaveLength(1);
    expect(native.boards[0]!.header).toBe('Fruits');
    expect(native.boards[0]!.shapes).toHaveLength(2);
    expect(native.lastId).toBeGreaterThanOrEqual(1);
  });

  it('surfaces adapter leftOut entries on Label it import instead of dropping them silently', () => {
    const read = readSource({ name: 'mixed.cueory.json', text: serialize(mixedSet('set-mixed-li')) }, 'label-it', { id: 'set-mixed-li-in', now: NOW });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const report = reportFor(read, 'label-it');
    expect(report.carried).toHaveLength(0);
    expect(report.refused.length + report.notes.length).toBeGreaterThan(0);
  });

  it('exports and re-imports a diagram through exporter and importer without losing shapes or links', () => {
    const files = exportFiles('diagram', { diagrams: [sampleDiagram()] }, { id: 'set-diag-1', now: NOW });
    expect(files.map((f) => f.id)).toEqual(['json', 'older']);
    expect(files[0]!.blocked).toEqual([]);
    expect(files[1]!.filename.endsWith('.drawio')).toBe(true);

    const read = readSource({ name: files[0]!.filename, text: files[0]!.text }, 'diagram', { id: 'set-diag-in', now: NOW });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const report = reportFor(read, 'diagram');
    expect(report.carried).toHaveLength(1);
    expect(report.refused).toEqual([]);

    const native = toolFor('diagram').fromSet(report.set);
    expect(native.diagrams).toHaveLength(1);
    expect(native.diagrams[0]!.title).toBe('Fruit map');
    expect(native.diagrams[0]!.diagram.shapes).toHaveLength(2);
    expect(native.diagrams[0]!.diagram.links).toHaveLength(1);
  });

  it('surfaces adapter leftOut entries on diagram import instead of dropping them silently', () => {
    const read = readSource({ name: 'mixed.cueory.json', text: serialize(mixedSet('set-mixed-dg')) }, 'diagram', { id: 'set-mixed-dg-in', now: NOW });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const report = reportFor(read, 'diagram');
    expect(report.carried).toHaveLength(0);
    expect(report.refused.length + report.notes.length).toBeGreaterThan(0);
  });

  it('has nothing to export while the picture or the canvas is empty', () => {
    const empty: LabelBoard = { ...sampleBoard(), shapes: [] };
    const blocked = (files: ReturnType<typeof exportFiles>) => files.map((f) => f.blocked);
    expect(blocked(exportFiles('label-it', { boards: [empty], lastId: 0 }, { id: 'set-e-1', now: NOW }))).toEqual([['There is nothing to export yet.']]);
    expect(blocked(exportFiles('diagram', { diagrams: [{ ...sampleDiagram(), diagram: { shapes: [], links: [] } }] }, { id: 'set-e-2', now: NOW })))
      .toEqual([['There is nothing to export yet.'], ['There is nothing to export yet.']]);
  });

  it.each(['label-it', 'diagram'] as const)('%s says why a file is not read, without a file ending no student typed', (mode) => {
    expect(typeProblem('cards.csv', mode)).toBe('Use a study set file.');
    const read = readSource({ name: 'notes', text: 'front,back' }, mode, { id: 'set-e-3', now: NOW });
    expect(read).toEqual({ ok: false, errors: ['This is not a Cueory study set.'] });
  });
});
