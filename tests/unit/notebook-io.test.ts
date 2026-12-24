import { getSchema } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import { notebookExtensions } from '../../src/islands/notebook/extensions';
import { exportPageMarkdown, exportPagesJson, importMarkdown, importNotebookJson, safeFilename } from '../../src/islands/notebook/io';
import type { NotebookPage } from '../../src/islands/notebook/pages';

describe('notebook import and export', () => {
  it('builds safe filenames', () => {
    expect(safeFilename('Fluid Balance Notes!', 'md')).toBe('fluid-balance-notes.md');
    expect(safeFilename('', 'json')).toBe('untitled.json');
  });

  it('exports a page to Markdown with headings, marks, lists, code, quotes, and tables', () => {
    const page: NotebookPage = {
      id: 'p1',
      title: 'Study Notes',
      courseId: 'fundamentals',
      parentId: null,
      trashed: false,
      doc: {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Overview' }] },
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Read ' },
              { type: 'text', text: 'carefully', marks: [{ type: 'bold' }] },
              { type: 'text', text: ' and ' },
              { type: 'text', text: 'check', marks: [{ type: 'italic' }] },
              { type: 'text', text: ' ' },
              { type: 'text', text: 'code()', marks: [{ type: 'code' }] },
            ],
          },
          {
            type: 'taskList',
            content: [
              { type: 'taskItem', attrs: { checked: true }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Done' }] }] },
              { type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Todo' }] }] },
            ],
          },
          { type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Remember this' }] }] },
          { type: 'codeBlock', attrs: { language: 'ts' }, content: [{ type: 'text', text: 'const x = 1;' }] },
          { type: 'horizontalRule' },
          {
            type: 'table',
            content: [
              {
                type: 'tableRow',
                content: [
                  { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A' }] }] },
                  { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'B' }] }] },
                ],
              },
              {
                type: 'tableRow',
                content: [
                  { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '1' }] }] },
                  { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '2' }] }] },
                ],
              },
            ],
          },
        ],
      },
    };

    const md = exportPageMarkdown(page);
    expect(md).toContain('# Study Notes');
    expect(md).toContain('## Overview');
    expect(md).toContain('Read **carefully** and *check* `code()`');
    expect(md).toContain('- [x] Done');
    expect(md).toContain('- [ ] Todo');
    expect(md).toContain('> Remember this');
    expect(md).toContain('```ts\nconst x = 1;\n```');
    expect(md).toContain('---');
    expect(md).toContain('| A | B |\n| --- | --- |\n| 1 | 2 |');
  });

  it('opens a page with code as plain text the editor can show', () => {
    const schema = getSchema(notebookExtensions());
    const words = (text: string) => ({ type: 'text', text });
    const open = (markdown: string) => {
      const { doc } = importMarkdown(markdown);
      expect(() => schema.nodeFromJSON(doc).check(), markdown).not.toThrow();
      return doc.content;
    };
    expect(open('keep me and `this`')).toEqual([{ type: 'paragraph', content: [words('keep me and '), words('this')] }]);
    expect(open('before\n\n```ts\none\n\n  two\n```\nafter')).toEqual([
      { type: 'paragraph', content: [words('before')] },
      { type: 'paragraph', content: [words('one'), { type: 'hardBreak' }, { type: 'hardBreak' }, words('  two')] },
      { type: 'paragraph', content: [words('after')] },
    ]);
    for (const empty of ['```\n```', '```\n\n```', '```']) expect(open(empty)).toEqual([{ type: 'paragraph' }]);
  });
  it('imports Markdown into a title and TipTap doc', () => {
    const imported = importMarkdown([
      '# My Imported Page',
      '',
      '## Key Points',
      '',
      '- First **item**',
      '- Second *item*',
      '',
      '- [ ] Review',
      '- [x] Quiz',
      '',
      '> Stay calm',
    ].join('\n'));

    expect(imported.title).toBe('My Imported Page');
    expect(imported.doc.type).toBe('doc');
    expect(imported.doc.content?.map((n) => n.type)).toEqual([
      'heading',
      'bulletList',
      'taskList',
      'blockquote',
    ]);
  });

  it('exports and imports JSON backups, skipping trashed pages and rejecting invalid JSON', () => {
    const pages: NotebookPage[] = [
      { id: 'p1', title: 'Active', courseId: 'med-surg-1', parentId: null, trashed: false, doc: { type: 'doc', content: [{ type: 'paragraph' }] } },
      { id: 'p2', title: 'Trashed', courseId: 'fundamentals', parentId: null, trashed: true, doc: null },
    ];
    const json = exportPagesJson(pages, new Date('2026-12-06T00:00:00.000Z'));
    const imported = importNotebookJson(json, 'fundamentals');
    expect(imported).toHaveLength(1);
    expect(imported[0]!.title).toBe('Active');
    expect(imported[0]!.courseId).toBe('med-surg-1');

    expect(() => importNotebookJson('{bad')).toThrow('could not be read');
    expect(() => importNotebookJson('{}')).toThrow('No notebook pages');
  });
});
