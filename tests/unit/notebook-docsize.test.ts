import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fitsOnPage, jsonbTextBytes, MAX_PAGE_DOC_BYTES } from '../../src/islands/notebook/docsize';
import { savePageArgs } from '../../src/islands/notebook/notebookstore';
import { scaledSize } from '../../src/islands/notebook/pictureresize';

describe('how big a page may be', () => {
  it('is the same limit the database checks', () => {
    const migration = readFileSync(new URL('../../supabase/migrations/20261218090000_notebooks_pages_clips.sql', import.meta.url), 'utf8');
    const cap = /constraint pages_doc_size check \(octet_length\(doc::text\) <= (\d+)\)/.exec(migration);
    expect(Number(cap?.[1])).toBe(MAX_PAGE_DOC_BYTES);
  });

  it('measures a page the way Postgres writes jsonb as text', () => {
    // Postgres writes {"a": 1, "b": [true, null, "é"]} for this value: a space after each ':' and ','.
    expect(jsonbTextBytes({ a: 1, b: [true, null, 'é'] })).toBe('{"a": 1, "b": [true, null, "é"]}'.length + 1);
    expect(jsonbTextBytes({})).toBe(2);
    expect(jsonbTextBytes([])).toBe(2);
    expect(jsonbTextBytes('say "hi"\n')).toBe(JSON.stringify('say "hi"\n').length);
  });

  it('lets a page in up to the limit and refuses one past it', () => {
    const page = (length: number) => ({ type: 'doc', content: [{ type: 'image', attrs: { src: `data:image/webp;base64,${'A'.repeat(length)}` } }] });
    const overhead = jsonbTextBytes(page(0));
    expect(fitsOnPage(page(MAX_PAGE_DOC_BYTES - overhead))).toBe(true);
    expect(fitsOnPage(page(MAX_PAGE_DOC_BYTES - overhead + 1))).toBe(false);
  });

  it('is not sent to the database when it is too large', () => {
    const big = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x'.repeat(MAX_PAGE_DOC_BYTES) }] }] };
    const page = { id: '00000000-0000-4000-8000-000000000001', title: 'Big', courseId: 'fundamentals', parentId: null, doc: big, trashed: false };
    expect(savePageArgs(page)).toBeNull();
    expect(savePageArgs({ ...page, doc: { type: 'doc' } })).not.toBeNull();
  });
});

describe('resizing a picture', () => {
  it('makes the longest side at most 1600 px and never enlarges', () => {
    expect(scaledSize(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(scaledSize(1000, 5000)).toEqual({ width: 320, height: 1600 });
    expect(scaledSize(800, 600)).toEqual({ width: 800, height: 600 });
  });
});
