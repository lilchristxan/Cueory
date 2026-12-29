import { Fragment, Node as PMNode, type Schema } from '@tiptap/pm/model';
import { EditorState, Selection, TextSelection, type Transaction } from '@tiptap/pm/state';
import type { BlockKind } from './blocks';

/**
 * Block operations on the notebook document, as pure functions over ProseMirror state, so they are unit tested in plain
 * Node. A "block" is a direct child of the document: a paragraph, a heading, a whole list, a quote, a toggle, a divider
 * or a picture. Every function returns a transaction to dispatch, or null when there is nothing to do.
 */
export interface TopBlock {
  node: PMNode;
  pos: number;
  index: number;
}

export function topBlocks(doc: PMNode): TopBlock[] {
  const blocks: TopBlock[] = [];
  doc.forEach((node, pos, index) => blocks.push({ node, pos, index }));
  return blocks;
}

/** The top-level block that contains a document position. */
export function topBlockAt(doc: PMNode, pos: number): TopBlock | null {
  const blocks = topBlocks(doc);
  const clamped = Math.max(0, Math.min(pos, doc.content.size));
  return blocks.find((block) => clamped >= block.pos && clamped < block.pos + block.node.nodeSize) ?? blocks.at(-1) ?? null;
}

export function kindOf(node: PMNode): BlockKind {
  switch (node.type.name) {
    case 'heading':
      return node.attrs.level === 1 ? 'h1' : node.attrs.level === 2 ? 'h2' : 'h3';
    case 'bulletList':
      return 'bullet';
    case 'orderedList':
      return 'number';
    case 'taskList':
      return 'todo';
    case 'toggle':
      return 'toggle';
    case 'blockquote':
      return 'quote';
    case 'horizontalRule':
      return 'divider';
    case 'image':
      return 'picture';
    default:
      return 'text';
  }
}

interface Line {
  content: Fragment;
  checked: boolean;
}

/** The lines of text inside a block, in reading order; a list item, a quote paragraph or a toggle's summary is one line. */
function linesOf(node: PMNode): Line[] {
  const lines: Line[] = [];
  if (node.isTextblock) return [{ content: node.content, checked: false }];
  node.descendants((child, _pos, parent) => {
    if (!child.isTextblock) return true;
    const checked = parent?.type.name === 'taskItem' ? Boolean(parent.attrs.checked) : false;
    lines.push({ content: child.content, checked });
    return false;
  });
  return lines;
}

function paragraph(schema: Schema, content: Fragment = Fragment.empty): PMNode {
  return schema.nodes.paragraph!.create(null, content);
}

function must(node: PMNode | null | undefined, what: string): PMNode {
  if (!node) throw new Error(`notebook: cannot build ${what}`);
  return node;
}

/** The nodes for a block of this kind holding these lines. An empty list of lines gives one empty block. */
function build(schema: Schema, kind: BlockKind, lines: Line[]): PMNode[] {
  const rows = lines.length > 0 ? lines : [{ content: Fragment.empty, checked: false }];
  const n = schema.nodes;
  switch (kind) {
    case 'text':
      return rows.map((row) => paragraph(schema, row.content));
    case 'h1':
    case 'h2':
    case 'h3': {
      const level = kind === 'h1' ? 1 : kind === 'h2' ? 2 : 3;
      return rows.map((row) => must(n.heading!.createAndFill({ level }, row.content), 'a heading'));
    }
    case 'bullet':
    case 'number': {
      const items = rows.map((row) => must(n.listItem!.create(null, paragraph(schema, row.content)), 'a list item'));
      return [must((kind === 'bullet' ? n.bulletList! : n.orderedList!).create(null, items), 'a list')];
    }
    case 'todo': {
      const items = rows.map((row) => must(n.taskItem!.create({ checked: row.checked }, paragraph(schema, row.content)), 'a to-do'));
      return [must(n.taskList!.create(null, items), 'a to-do list')];
    }
    case 'quote':
      return [must(n.blockquote!.create(null, rows.map((row) => paragraph(schema, row.content))), 'a quote')];
    case 'toggle': {
      const [first, ...rest] = rows;
      const summary = must(n.toggleSummary!.create(null, first!.content), 'a toggle');
      const body = must(
        n.toggleBody!.create(null, rest.length > 0 ? rest.map((row) => paragraph(schema, row.content)) : paragraph(schema)),
        'a toggle',
      );
      return [must(n.toggle!.create({ open: true }, [summary, body]), 'a toggle')];
    }
    case 'divider':
      return [must(n.horizontalRule!.create(), 'a divider'), paragraph(schema)];
    case 'picture':
      return [paragraph(schema)];
  }
}

function caretIn(doc: PMNode, pos: number): Selection {
  return Selection.near(doc.resolve(Math.min(pos + 1, doc.content.size)), 1);
}

/** Turn the block at a position into another kind of text block, keeping its text and marks. */
export function turnInto(state: EditorState, blockPos: number, kind: BlockKind): Transaction | null {
  if (kind === 'divider' || kind === 'picture') return null;
  const block = topBlockAt(state.doc, blockPos);
  if (!block) return null;
  const current = kindOf(block.node);
  if (current === 'divider' || current === 'picture') return null;
  if (current === kind) return null;
  const nodes = build(state.schema, kind, linesOf(block.node));
  const tr = state.tr.replaceWith(block.pos, block.pos + block.node.nodeSize, nodes);
  return tr.setSelection(endOfFirstLine(tr.doc, block.pos)).scrollIntoView();
}

function endOfFirstLine(doc: PMNode, blockPos: number): Selection {
  const start = doc.resolve(Math.min(blockPos + 1, doc.content.size));
  const selection = Selection.near(start, 1);
  if (selection instanceof TextSelection) {
    const $pos = selection.$from;
    return TextSelection.create(doc, $pos.end());
  }
  return selection;
}

/** Swap the block with its neighbour above (-1) or below (1). The caret goes with it. */
export function moveBlock(state: EditorState, blockPos: number, direction: -1 | 1): Transaction | null {
  const blocks = topBlocks(state.doc);
  const here = topBlockAt(state.doc, blockPos);
  if (!here) return null;
  const other = blocks[here.index + direction];
  if (!other) return null;
  const [first, second] = direction === -1 ? [other, here] : [here, other];
  const start = first.pos;
  const end = second.pos + second.node.nodeSize;
  const caretOffset = Math.max(0, state.selection.from - here.pos);
  const tr = state.tr.replaceWith(start, end, [second.node, first.node]);
  const movedPos = direction === -1 ? start : start + second.node.nodeSize;
  const target = Math.min(movedPos + Math.min(caretOffset, here.node.nodeSize - 1), tr.doc.content.size);
  return tr.setSelection(Selection.near(tr.doc.resolve(target), 1)).scrollIntoView();
}

export function canMove(doc: PMNode, blockPos: number, direction: -1 | 1): boolean {
  const here = topBlockAt(doc, blockPos);
  if (!here) return false;
  return Boolean(topBlocks(doc)[here.index + direction]);
}

/** A copy of the block right below it, with the caret in the copy. */
export function duplicateBlock(state: EditorState, blockPos: number): Transaction | null {
  const block = topBlockAt(state.doc, blockPos);
  if (!block) return null;
  const at = block.pos + block.node.nodeSize;
  const tr = state.tr.insert(at, block.node.copy(block.node.content));
  return tr.setSelection(caretIn(tr.doc, at)).scrollIntoView();
}

/** Remove the block. A page is never left without a block: the last one is replaced by an empty text block. */
export function deleteBlock(state: EditorState, blockPos: number): Transaction | null {
  const block = topBlockAt(state.doc, blockPos);
  if (!block) return null;
  const from = block.pos;
  const to = block.pos + block.node.nodeSize;
  const tr = state.doc.childCount === 1 ? state.tr.replaceWith(from, to, paragraph(state.schema)) : state.tr.delete(from, to);
  const at = Math.min(from, tr.doc.content.size);
  return tr.setSelection(Selection.near(tr.doc.resolve(at), -1)).scrollIntoView();
}

/** An empty block of this kind right below the block at a position, with the caret in it. A divider is followed by a text block. */
export function insertBlockAfter(state: EditorState, blockPos: number, kind: BlockKind, text = ''): Transaction | null {
  const block = topBlockAt(state.doc, blockPos);
  if (!block) return null;
  const at = block.pos + block.node.nodeSize;
  const content = text ? Fragment.from(state.schema.text(text)) : Fragment.empty;
  const nodes = kind === 'picture' ? [paragraph(state.schema)] : build(state.schema, kind, [{ content, checked: false }]);
  const tr = state.tr.insert(at, nodes);
  const caret = kind === 'divider' ? at + nodes[0]!.nodeSize : at;
  const selection = kind === 'divider' ? caretIn(tr.doc, caret - 1) : endOfFirstLine(tr.doc, at);
  return tr.setSelection(selection).scrollIntoView();
}

/**
 * The block the caret is in becomes this kind (the "/" menu and the markdown shortcuts). A text block that holds only this
 * line is turned; a line inside a list, quote or toggle gets a new block below the whole container instead.
 */
export function applyKindAtSelection(state: EditorState, kind: BlockKind): Transaction | null {
  const { $from } = state.selection;
  const block = topBlockAt(state.doc, $from.pos);
  if (!block) return null;
  if (kind === 'divider') {
    const emptyText = $from.parent.type.name === 'paragraph' && block.node.type.name === 'paragraph' && block.node.content.size === 0;
    if (emptyText) {
      const nodes = [state.schema.nodes.horizontalRule!.create(), paragraph(state.schema)];
      const tr = state.tr.replaceWith(block.pos, block.pos + block.node.nodeSize, nodes);
      return tr.setSelection(caretIn(tr.doc, block.pos + 1)).scrollIntoView();
    }
    return insertBlockAfter(state, block.pos, 'divider');
  }
  if (block.node.isTextblock) {
    if (kind === 'text' && block.node.type.name === 'paragraph') return state.tr;
    return turnInto(state, block.pos, kind) ?? state.tr;
  }
  return insertBlockAfter(state, block.pos, kind);
}

/** The text of the block's line before the caret, for the "/" menu and the shortcuts. */
export function textBeforeCaret(state: EditorState): string {
  const { $from } = state.selection;
  if (!$from.parent.isTextblock) return '';
  return $from.parent.textBetween(0, $from.parentOffset, undefined, '￼');
}

export function emptyDocJSON() {
  return { type: 'doc', content: [{ type: 'paragraph' }] };
}

/**
 * Remove the typed marker (the "/query" or "# "), then make the line the chosen block, as one undo step.
 * `remove` is how many characters before the caret to take out first.
 */
export function chooseBlock(state: EditorState, kind: BlockKind, remove = 0): Transaction | null {
  const from = state.selection.from;
  const cleared = state.tr;
  if (remove > 0) cleared.delete(from - remove, from);
  const after = state.apply(cleared);
  const turned = applyKindAtSelection(after, kind);
  if (!turned) return remove > 0 ? cleared : null;
  const merged = state.tr;
  for (const step of cleared.steps) merged.step(step);
  for (const step of turned.steps) merged.step(step);
  const target = Math.min(turned.selection.from, merged.doc.content.size);
  return merged.setSelection(Selection.near(merged.doc.resolve(target), 1)).scrollIntoView();
}

/** A picture block in place of an empty text line, or below the block the caret is in. The text alternative is required. */
export function insertPicture(state: EditorState, src: string, alt: string): Transaction | null {
  const image = state.schema.nodes.image?.create({ src, alt });
  if (!image) return null;
  const block = topBlockAt(state.doc, state.selection.from);
  if (!block) return null;
  const emptyLine = block.node.type.name === 'paragraph' && block.node.content.size === 0;
  const start = emptyLine ? block.pos : block.pos + block.node.nodeSize;
  const end = emptyLine ? block.pos + block.node.nodeSize : start;
  const tr = state.tr.replaceWith(start, end, [image, paragraph(state.schema)]);
  return tr.setSelection(caretIn(tr.doc, start + image.nodeSize)).scrollIntoView();
}
