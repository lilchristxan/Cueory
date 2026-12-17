import { getSchema } from '@tiptap/core';
import { Node as PMNode } from '@tiptap/pm/model';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { describe, expect, it } from 'vitest';
import { notebookExtensions } from '../../src/islands/notebook/extensions';
import {
  applyKindAtSelection, canMove, deleteBlock, duplicateBlock, insertBlockAfter, kindOf, moveBlock, textBeforeCaret, topBlocks, turnInto,
} from '../../src/islands/notebook/transforms';

const schema = getSchema(notebookExtensions());

const p = (text = '') => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : undefined });
const h = (level: number, text: string) => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text }] });
const ul = (...items: string[]) => ({ type: 'bulletList', content: items.map((t) => ({ type: 'listItem', content: [p(t)] })) });
const todo = (...items: Array<[string, boolean]>) => ({
  type: 'taskList',
  content: items.map(([t, checked]) => ({ type: 'taskItem', attrs: { checked }, content: [p(t)] })),
});

function stateOf(...blocks: unknown[]): EditorState {
  return EditorState.create({ doc: PMNode.fromJSON(schema, { type: 'doc', content: blocks }) });
}
const kinds = (state: EditorState) => topBlocks(state.doc).map((b) => kindOf(b.node));
const texts = (state: EditorState) => topBlocks(state.doc).map((b) => b.node.textContent);
const apply = (state: EditorState, tr: ReturnType<typeof turnInto>) => {
  expect(tr).not.toBeNull();
  return state.apply(tr!);
};
const posOf = (state: EditorState, index: number) => topBlocks(state.doc)[index]!.pos;

describe('turn into', () => {
  it('turns a paragraph into each text block and keeps its words', () => {
    for (const [kind, expected] of [['h1', 'h1'], ['h2', 'h2'], ['h3', 'h3'], ['bullet', 'bullet'], ['number', 'number'], ['todo', 'todo'], ['quote', 'quote'], ['toggle', 'toggle']] as const) {
      const start = stateOf(p('Mix first'));
      const next = apply(start, turnInto(start, 0, kind));
      expect(kinds(next), kind).toEqual([expected]);
      expect(texts(next)[0], kind).toBe('Mix first');
    }
  });

  it('turns a list back into text with one paragraph per item', () => {
    const start = stateOf(ul('a', 'b', 'c'));
    const next = apply(start, turnInto(start, 0, 'text'));
    expect(kinds(next)).toEqual(['text', 'text', 'text']);
    expect(texts(next)).toEqual(['a', 'b', 'c']);
  });

  it('turns a to-do list into a bulleted list with every item', () => {
    const start = stateOf(todo(['a', true], ['b', false]));
    const next = apply(start, turnInto(start, 0, 'bullet'));
    expect(kinds(next)).toEqual(['bullet']);
    expect(next.doc.child(0).childCount).toBe(2);
    expect(texts(next)).toEqual(['ab']);
  });

  it('makes the first line the toggle title and the rest its folded blocks', () => {
    const start = stateOf(ul('Why first?', 'They spread evenly.'));
    const next = apply(start, turnInto(start, 0, 'toggle'));
    const toggle = next.doc.child(0);
    expect(toggle.type.name).toBe('toggle');
    expect(toggle.child(0).textContent).toBe('Why first?');
    expect(toggle.child(1).textContent).toBe('They spread evenly.');
    const back = apply(next, turnInto(next, 0, 'text'));
    expect(texts(back)).toEqual(['Why first?', 'They spread evenly.']);
  });

  it('does nothing for the same kind, a divider or a picture target', () => {
    const start = stateOf(h(1, 'Title'), p('x'));
    expect(turnInto(start, 0, 'h1')).toBeNull();
    expect(turnInto(start, 0, 'divider')).toBeNull();
    expect(turnInto(start, 0, 'picture')).toBeNull();
    const rule = stateOf({ type: 'horizontalRule' }, p('x'));
    expect(turnInto(rule, 0, 'text')).toBeNull();
  });

  it('ends with the caret in the new block', () => {
    const start = stateOf(p('one'), p('two'));
    const next = apply(start, turnInto(start, posOf(start, 1), 'h2'));
    expect(next.selection.$from.parent.type.name).toBe('heading');
    expect(next.selection.$from.parent.textContent).toBe('two');
  });
});

describe('move up and down', () => {
  const start = stateOf(p('a'), h(2, 'b'), ul('c'));

  it('swaps a block with its neighbour', () => {
    const down = apply(start, moveBlock(start, posOf(start, 0), 1));
    expect(texts(down)).toEqual(['b', 'a', 'c']);
    expect(kinds(down)).toEqual(['h2', 'text', 'bullet']);
    const up = apply(start, moveBlock(start, posOf(start, 2), -1));
    expect(texts(up)).toEqual(['a', 'c', 'b']);
  });

  it('keeps the caret in the moved block so it can move again', () => {
    const caretInA = start.apply(start.tr.setSelection(TextSelection.create(start.doc, 2)));
    const once = apply(caretInA, moveBlock(caretInA, posOf(caretInA, 0), 1));
    expect(once.selection.$from.parent.textContent).toBe('a');
    const twice = apply(once, moveBlock(once, topBlocks(once.doc)[1]!.pos, 1));
    expect(texts(twice)).toEqual(['b', 'c', 'a']);
  });

  it('refuses to move past either end', () => {
    expect(moveBlock(start, posOf(start, 0), -1)).toBeNull();
    expect(moveBlock(start, posOf(start, 2), 1)).toBeNull();
    expect(canMove(start.doc, posOf(start, 0), -1)).toBe(false);
    expect(canMove(start.doc, posOf(start, 0), 1)).toBe(true);
  });
});

describe('duplicate, delete and insert', () => {
  it('duplicates a block right below it', () => {
    const start = stateOf(h(1, 'Title'), p('x'));
    const next = apply(start, duplicateBlock(start, 0));
    expect(texts(next)).toEqual(['Title', 'Title', 'x']);
    expect(kinds(next)).toEqual(['h1', 'h1', 'text']);
  });

  it('deletes a block and never leaves the page empty', () => {
    const start = stateOf(p('a'), p('b'));
    const one = apply(start, deleteBlock(start, posOf(start, 0)));
    expect(texts(one)).toEqual(['b']);
    const none = apply(one, deleteBlock(one, 0));
    expect(kinds(none)).toEqual(['text']);
    expect(texts(none)).toEqual(['']);
  });

  it('inserts an empty block below, with a divider followed by a text block', () => {
    const start = stateOf(p('a'));
    const todoBelow = apply(start, insertBlockAfter(start, 0, 'todo'));
    expect(kinds(todoBelow)).toEqual(['text', 'todo']);
    const dividerBelow = apply(start, insertBlockAfter(start, 0, 'divider'));
    expect(kinds(dividerBelow)).toEqual(['text', 'divider', 'text']);
    expect(dividerBelow.selection.$from.parent.type.name).toBe('paragraph');
  });

  it('adds a slash to a new line below the block', () => {
    const start = stateOf(h(1, 'a'));
    const next = apply(start, insertBlockAfter(start, 0, 'text', '/'));
    expect(texts(next)).toEqual(['a', '/']);
    expect(textBeforeCaret(next)).toBe('/');
  });
});

describe('apply a kind at the caret', () => {
  it('turns an empty line into the chosen block', () => {
    const start = stateOf(p('a'), p(''));
    const atEnd = start.apply(start.tr.setSelection(TextSelection.create(start.doc, start.doc.content.size - 1)));
    const next = apply(atEnd, applyKindAtSelection(atEnd, 'h2'));
    expect(kinds(next)).toEqual(['text', 'h2']);
  });

  it('replaces an empty line with a divider and leaves a text line after it', () => {
    const start = stateOf(p('a'), p(''));
    const atEnd = start.apply(start.tr.setSelection(TextSelection.create(start.doc, start.doc.content.size - 1)));
    const next = apply(atEnd, applyKindAtSelection(atEnd, 'divider'));
    expect(kinds(next)).toEqual(['text', 'divider', 'text']);
  });

  it('puts a new block below a list rather than turning the whole list', () => {
    const start = stateOf(ul('a', 'b'));
    const inList = start.apply(start.tr.setSelection(TextSelection.create(start.doc, 4)));
    const next = apply(inList, applyKindAtSelection(inList, 'h1'));
    expect(kinds(next)).toEqual(['bullet', 'h1']);
  });
});
