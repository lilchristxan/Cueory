import { getSchema } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import { notebookExtensions } from '../../src/islands/notebook/extensions';
import { importMarkdown } from '../../src/islands/notebook/io';

const words = (text: string) => ({ type: 'text', text });
const paragraph = (...content: object[]) => ({ type: 'paragraph', content });

describe('importing Markdown that contains code', () => {
  const schema = getSchema(notebookExtensions());
  const open = (markdown: string) => {
    const { doc } = importMarkdown(markdown);
    expect(() => schema.nodeFromJSON(doc).check(), markdown).not.toThrow();
    return doc.content;
  };

  it('opens the page with the code as plain text the editor can show', () => {
    expect(open('keep me and `this`')).toEqual([paragraph(words('keep me and '), words('this'))]);
    expect(open('before\n\n```ts\none\n\n  two\n```\nafter')).toEqual([
      paragraph(words('before')),
      paragraph(words('one'), { type: 'hardBreak' }, { type: 'hardBreak' }, words('  two')),
      paragraph(words('after')),
    ]);
  });

  it('keeps the words of a line that starts with code between three backticks', () => {
    const text = JSON.stringify(open('start\n```one``` two\n\nthree'));
    for (const word of ['start', 'one', 'two', 'three']) expect(text).toContain(word);
    expect(open('```one``` two\n\nthree')).toHaveLength(2);
  });

  it('reads everything up to a closing line of enough backticks as code', () => {
    const lines = (...text: string[]) => paragraph(...text.flatMap((line, n) => [...(n > 0 ? [{ type: 'hardBreak' }] : []), words(line)]));
    expect(open('````\none\n# two\n```\nthree\n````\n\nafter')).toEqual([lines('one', '# two', '```', 'three'), paragraph(words('after'))]);
    expect(open('```\none\n```two``` three\nfour\n``` \nafter')).toEqual([lines('one', '```two``` three', 'four'), paragraph(words('after'))]);
  });

  it('opens a page with only an empty code block', () => {
    for (const empty of ['```\n```', '```\n\n```', '```']) expect(open(empty)).toEqual([{ type: 'paragraph' }]);
  });
});
