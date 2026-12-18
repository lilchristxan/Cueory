import { Extension, Node, mergeAttributes } from '@tiptap/core';
import Highlight from '@tiptap/extension-highlight';
import Image from '@tiptap/extension-image';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import { matchShortcut } from './shortcuts';
import { chooseBlock, topBlockAt, turnInto } from './transforms';

/**
 * The notebook's editor engine: TipTap (MIT, self-hosted from npm) on ProseMirror. No TipTap Pro or Cloud package is used.
 * This file lists the extensions; the block operations themselves are plain functions in transforms.ts.
 */

const chevronOpen = 'M6 9l6 6 6-6';
const chevronClosed = 'M9 5l7 7-7 7';

function chevron(open: boolean): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', open ? chevronOpen : chevronClosed);
  svg.append(path);
  return svg;
}

export const ToggleSummary = Node.create({
  name: 'toggleSummary',
  content: 'inline*',
  defining: true,
  parseHTML: () => [{ tag: 'div[data-nb-summary]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-nb-summary': '' }), 0],
});

export const ToggleBody = Node.create({
  name: 'toggleBody',
  content: 'block+',
  defining: true,
  parseHTML: () => [{ tag: 'div[data-nb-body]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-nb-body': '' }), 0],
});

/** Enter in a toggle's line: move into its folded blocks, opening the toggle first. False when the caret is elsewhere. */
export function enterToggleBody(view: import('@tiptap/pm/view').EditorView): boolean {
  const { state } = view;
  const { $from } = state.selection;
  if ($from.parent.type.name !== 'toggleSummary') return false;
  const togglePos = $from.before($from.depth - 1);
  const toggle = state.doc.nodeAt(togglePos);
  if (!toggle) return false;
  const bodyStart = togglePos + 1 + toggle.child(0).nodeSize + 1;
  const tr = state.tr;
  if (!toggle.attrs.open) tr.setNodeMarkup(togglePos, undefined, { ...toggle.attrs, open: true });
  tr.setSelection(TextSelection.create(tr.doc, bodyStart + 1));
  view.dispatch(tr.scrollIntoView());
  return true;
}

/** A block with a line of text that folds away the blocks under it. The arrow button opens and closes it. */
export const Toggle = Node.create({
  name: 'toggle',
  priority: 1000,
  group: 'block',
  content: 'toggleSummary toggleBody',
  defining: true,
  addAttributes() {
    return { open: { default: true, parseHTML: (el) => el.getAttribute('data-open') !== 'false', rendered: false } };
  },
  parseHTML: () => [{ tag: 'div[data-nb-toggle]' }],
  renderHTML: ({ node, HTMLAttributes }) => [
    'div',
    mergeAttributes(HTMLAttributes, { 'data-nb-toggle': '', 'data-open': node.attrs.open ? 'true' : 'false' }),
    0,
  ],
  addNodeView() {
    return ({ node: initial, editor, getPos }) => {
      let node = initial;
      const dom = document.createElement('div');
      dom.className = 'nb-toggle';
      dom.setAttribute('data-nb-toggle', '');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'nb-toggle-button';
      button.contentEditable = 'false';
      const contentDOM = document.createElement('div');
      contentDOM.className = 'nb-toggle-content';
      dom.append(button, contentDOM);
      const paint = () => {
        const open = Boolean(node.attrs.open);
        dom.setAttribute('data-open', open ? 'true' : 'false');
        button.setAttribute('aria-expanded', open ? 'true' : 'false');
        button.setAttribute('aria-label', open ? 'Collapse' : 'Expand');
        button.replaceChildren(chevron(open));
      };
      paint();
      button.addEventListener('mousedown', (event) => event.preventDefault());
      button.addEventListener('click', () => {
        const pos = getPos();
        if (typeof pos !== 'number') return;
        editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, open: !node.attrs.open }));
      });
      return {
        dom,
        contentDOM,
        update(updated) {
          if (updated.type !== node.type) return false;
          node = updated;
          paint();
          return true;
        },
        stopEvent: (event) => event.target instanceof Element && button.contains(event.target),
        ignoreMutation: (mutation) => !contentDOM.contains(mutation.target) && mutation.type !== 'selection',
      };
    };
  },
  addKeyboardShortcuts() {
    return {
      // Enter at the end of the toggle's line moves into the folded blocks, opening the toggle first.
      Enter: ({ editor }) => enterToggleBody(editor.view),
      // Backspace in an empty toggle line turns the toggle back into a text block.
      Backspace: ({ editor }) => {
        const { state } = editor;
        const { $from, empty } = state.selection;
        if (!empty || $from.parent.type.name !== 'toggleSummary' || $from.parentOffset !== 0) return false;
        const block = topBlockAt(state.doc, $from.pos);
        const tr = block ? turnInto(state, block.pos, 'text') : null;
        if (!tr) return false;
        editor.view.dispatch(tr);
        return true;
      },
    };
  },
});

/** The silent markdown shortcuts (# ## ### - 1. [] >) and Backspace to step a heading back to text. */
export const Shortcuts = Extension.create({
  name: 'notebookShortcuts',
  priority: 1000,
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handleTextInput(view, from, to, text) {
            if (text !== ' ') return false;
            const { state } = view;
            const { $from } = state.selection;
            if (!state.selection.empty || from !== to || $from.depth !== 1 || $from.parent.type.name !== 'paragraph') return false;
            const before = $from.parent.textBetween(0, $from.parentOffset);
            if ($from.parent.content.size !== $from.parentOffset) return false;
            const kind = matchShortcut(before);
            if (!kind) return false;
            const tr = chooseBlock(state, kind, from - $from.start());
            if (!tr) return false;
            view.dispatch(tr);
            return true;
          },
        },
      }),
    ];
  },
  addKeyboardShortcuts() {
    return {
      Backspace: ({ editor }) => {
        const { state } = editor;
        const { $from, empty } = state.selection;
        if (!empty || $from.parentOffset !== 0 || $from.depth !== 1 || $from.parent.type.name !== 'heading') return false;
        const tr = turnInto(state, $from.before(1), 'text');
        if (!tr) return false;
        editor.view.dispatch(tr);
        return true;
      },
    };
  },
});

export function notebookExtensions() {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      code: false,
      codeBlock: false,
      link: {
        openOnClick: false,
        autolink: true,
        defaultProtocol: 'https',
        protocols: ['mailto'],
        HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' },
      },
    }),
    Highlight,
    TaskList,
    TaskItem.configure({ nested: false }),
    Image.configure({ inline: false, allowBase64: true, HTMLAttributes: { class: 'nb-picture', draggable: 'false' } }),
    ToggleSummary,
    ToggleBody,
    Toggle,
    Shortcuts,
  ];
}
