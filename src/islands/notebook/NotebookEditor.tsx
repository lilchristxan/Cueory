import { Editor, type JSONContent } from '@tiptap/core';
import { TextSelection, type EditorState } from '@tiptap/pm/state';
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import { blockLabel, filterBlocks, turnIntoOptions, type BlockKind } from './blocks';
import { enterToggleBody, notebookExtensions } from './extensions';
import { placeFloating } from './floating';
import { Icon, blockGlyph } from './icons';
import { Menu, type MenuItem } from './Menu';
import { Sheet, type SheetRow } from './Sheet';
import { normalizeHref, slashContext } from './shortcuts';
import {
  canMove, chooseBlock, deleteBlock, duplicateBlock, emptyDocJSON, insertBlockAfter, insertPicture, kindOf, moveBlock, textBeforeCaret, topBlockAt, turnInto,
} from './transforms';
import type { NotebookPage } from './pages';

interface Props {
  page: NotebookPage;
  phone: boolean;
  titleRef: RefObject<HTMLInputElement | null>;
  onTitle: (title: string) => void;
  /** `now` skips the short wait: used when the editor closes, so no typing is lost between pages. */
  onDoc: (pageId: string, doc: JSONContent) => void;
  onClose: () => void;
}

const MAX_PICTURE = 5 * 1024 * 1024;
const pictureTypes = 'image/png,image/jpeg,image/webp,image/gif';

type Panel = null | { kind: 'handle'; pos: number } | { kind: 'turn' } | { kind: 'link' };
type SheetView = null | 'add' | 'turn' | 'move' | 'cueory';

export function NotebookEditor({ page, phone, titleRef, onTitle, onDoc, onClose }: Props) {
  const column = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const slashEl = useRef<HTMLDivElement>(null);
  const bubbleEl = useRef<HTMLDivElement>(null);
  const handleEl = useRef<HTMLDivElement>(null);
  const handleButton = useRef<HTMLButtonElement>(null);
  const gutterEl = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const linkInput = useRef<HTMLInputElement>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const [focused, setFocused] = useState(false);
  const [bubbleFocus, setBubbleFocus] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [sheet, setSheet] = useState<SheetView>(null);
  const [slashIndex, setSlashIndex] = useState({ query: '', index: 0 });
  const [slashFlyout, setSlashFlyout] = useState(false);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [linkError, setLinkError] = useState(false);
  const [pictureError, setPictureError] = useState('');
  const blurTimer = useRef<number | undefined>(undefined);
  const slashKeys = useRef<(event: KeyboardEvent) => boolean>(() => false);
  const indexRef = useRef({ query: '', index: 0 });
  const dismissedRef = useRef<number | null>(null);
  const latest = useRef({ onDoc, onClose, pageId: page.id });
  latest.current = { onDoc, onClose, pageId: page.id };

  // One editor per page. Every change was handed over as it was made, so closing only asks for it to be kept now: sending the
  // text again here would write over a clip that was just put on this page.
  useEffect(() => {
    const instance = new Editor({
      element: host.current!,
      extensions: notebookExtensions(),
      content: page.doc ?? emptyDocJSON(),
      injectCSS: false,
      editorProps: {
        attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Page content', class: 'nb-prose' },
        handleKeyDown: (view, event) => (event.key === 'Enter' && !event.shiftKey && !event.isComposing && enterToggleBody(view)) || slashKeys.current(event),
        handleDOMEvents: {
          // Android's keyboard reports Enter as an input event instead of a key, so the toggle's Enter is caught here as well.
          beforeinput: (view, event) => {
            if ((event as InputEvent).inputType !== 'insertParagraph' || !enterToggleBody(view)) return false;
            event.preventDefault();
            return true;
          },
          focus: () => {
            window.clearTimeout(blurTimer.current);
            setFocused(true);
            return false;
          },
          blur: () => {
            window.clearTimeout(blurTimer.current);
            blurTimer.current = window.setTimeout(() => setFocused(false), 150);
            return false;
          },
        },
      },
      onUpdate: ({ editor: e }) => latest.current.onDoc(latest.current.pageId, e.getJSON()),
    });
    instance.on('transaction', () => bump());
    setEditor(instance);
    return () => {
      window.clearTimeout(blurTimer.current);
      latest.current.onClose();
      instance.destroy();
    };
    // The editor is made once for this page: the parent remounts it with a new key for another page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const state = editor?.state;
  const selection = state?.selection;
  const block = state && selection ? topBlockAt(state.doc, selection.from) : null;
  const blockKind: BlockKind = block ? kindOf(block.node) : 'text';
  const empty = Boolean(state && state.doc.childCount === 1 && state.doc.firstChild?.type.name === 'paragraph' && state.doc.firstChild.content.size === 0);

  // ---- the "/" menu ----
  // The key handler reads the live editor, not what was last drawn: keys can arrive faster than the screen updates.
  const slashFor = (st: EditorState | undefined) => {
    if (!st || !st.selection.empty || st.selection.$from.parent.type.name !== 'paragraph') return null;
    const text = textBeforeCaret(st);
    const ctx = text ? slashContext(text) : null;
    return ctx ? { ctx, start: st.selection.from - ctx.length } : null;
  };
  const slashItemsFor = (query: string, remove: number): MenuItem[] => {
    const typed = query.toLowerCase();
    const items: MenuItem[] = filterBlocks(query).map((option) => ({ id: option.kind, label: option.label, icon: blockGlyph(option.kind), onSelect: () => choose(option.kind, remove) }));
    if (typed === '' || 'from cueory'.startsWith(typed) || 'cueory'.startsWith(typed)) items.push({ id: 'cueory', label: 'From Cueory', icon: <Icon name="cueory" />, children: [], emptyText: 'Nothing saved yet' });
    return items;
  };
  const liveSlash = slashFor(state);
  const slash = liveSlash?.ctx ?? null;
  const slashStart = liveSlash?.start ?? null;
  const slashQuery = slash?.query ?? '';
  const slashOpen = slash !== null && slashStart !== dismissedAt && slashItemsFor(slashQuery, 0).length > 0;
  const slashActive = slashIndex.query === slashQuery ? slashIndex.index : 0;
  indexRef.current = slashIndex;
  dismissedRef.current = dismissedAt;

  const choose = useCallback(
    (kind: BlockKind, remove: number) => {
      if (!editor) return;
      if (kind === 'picture') {
        if (remove > 0) editor.view.dispatch(editor.state.tr.delete(editor.state.selection.from - remove, editor.state.selection.from));
        fileInput.current?.click();
        return;
      }
      const tr = chooseBlock(editor.state, kind, remove);
      if (tr) editor.view.dispatch(tr);
      editor.view.focus();
    },
    [editor],
  );

  const slashItems: MenuItem[] = slashOpen ? slashItemsFor(slashQuery, slash?.length ?? 0) : [];
  const activeSlashId = slashItems[Math.min(slashActive, slashItems.length - 1)]?.id ?? null;

  slashKeys.current = (event) => {
    if (!editor) return false;
    const live = slashFor(editor.state);
    if (!live || live.start === dismissedRef.current) return false;
    const items = slashItemsFor(live.ctx.query, live.ctx.length);
    if (items.length === 0) return false;
    const current = indexRef.current.query === live.ctx.query ? indexRef.current.index : 0;
    const set = (index: number) => {
      indexRef.current = { query: live.ctx.query, index };
      setSlashIndex(indexRef.current);
      setSlashFlyout(false);
    };
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      set(event.key === 'ArrowDown' ? (current + 1) % items.length : (current - 1 + items.length) % items.length);
      return true;
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault();
      const item = items[Math.min(current, items.length - 1)]!;
      if (item.children) setSlashFlyout(true);
      else item.onSelect?.();
      return true;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      dismissedRef.current = live.start;
      setDismissedAt(live.start);
      setSlashFlyout(false);
      return true;
    }
    return false;
  };

  useEffect(() => {
    if (!slash) {
      setDismissedAt(null);
      setSlashFlyout(false);
    }
  }, [slash]);

  useEffect(() => {
    if (!editor) return;
    const dom = editor.view.dom;
    if (slashOpen && activeSlashId) {
      dom.setAttribute('aria-activedescendant', `nb-opt-${activeSlashId}`);
      dom.setAttribute('aria-controls', 'nb-slash-menu');
    } else {
      dom.removeAttribute('aria-activedescendant');
      dom.removeAttribute('aria-controls');
    }
  }, [editor, slashOpen, activeSlashId]);

  useLayoutEffect(() => {
    if (!slashOpen || !editor || !slashEl.current || !column.current || slashStart === null) return;
    const coords = editor.view.coordsAtPos(slashStart);
    placeFloating(slashEl.current, column.current, coords, 'auto');
  });

  // ---- the selection bubble ----
  const ranged = Boolean(selection && !selection.empty && selection instanceof TextSelection && selection.$from.parent.isTextblock);
  const bubbleOpen = ranged && (focused || bubbleFocus || panel?.kind === 'turn' || panel?.kind === 'link');

  useLayoutEffect(() => {
    if (!bubbleOpen || !editor || !bubbleEl.current || !column.current || !selection) return;
    const start = editor.view.coordsAtPos(selection.from);
    const end = editor.view.coordsAtPos(selection.to);
    const sameLine = Math.abs(start.top - end.top) < 4;
    const anchor = { left: sameLine ? (start.left + end.right) / 2 : start.left + 24, top: start.top, bottom: end.bottom };
    const room = start.top - 56 > bubbleEl.current.offsetHeight + 12;
    placeFloating(bubbleEl.current, column.current, anchor, room ? 'above' : 'below', true);
  });

  useEffect(() => {
    if (panel?.kind === 'link') linkInput.current?.focus();
  }, [panel]);

  useEffect(() => {
    if (!bubbleOpen && panel && panel.kind !== 'handle') setPanel(null);
  }, [bubbleOpen, panel]);

  // ---- the gutter: + and the handle, beside the block under the pointer or the caret ----
  const gutterIndex = hover ?? (block ? block.index : null);
  const gutterBlock = state && gutterIndex !== null ? (state.doc.maybeChild(gutterIndex) ? { index: gutterIndex, pos: topPos(state.doc, gutterIndex) } : null) : null;
  useLayoutEffect(() => {
    if (phone || !editor || !gutterEl.current || !column.current || !gutterBlock) return;
    const dom = editor.view.nodeDOM(gutterBlock.pos);
    if (!(dom instanceof HTMLElement)) return;
    const top = dom.getBoundingClientRect().top - column.current.getBoundingClientRect().top;
    const line = Number.parseFloat(getComputedStyle(dom).lineHeight) || 28;
    gutterEl.current.style.setProperty('--nb-y', `${Math.round(top + Math.min(line, 48) / 2 - 22)}px`);
  });

  useLayoutEffect(() => {
    if (panel?.kind !== 'handle' || !handleEl.current || !column.current || !gutterEl.current) return;
    const rect = gutterEl.current.getBoundingClientRect();
    placeFloating(handleEl.current, column.current, { left: rect.left + 44, top: rect.top, bottom: rect.top + 44 }, 'below');
  });

  const onPointerMove = (event: React.PointerEvent) => {
    if (!editor || phone || event.pointerType !== 'mouse') return;
    const target = event.target as HTMLElement;
    if (target.closest('.nb-gutter')) return;
    let el: HTMLElement | null = target;
    while (el && el.parentElement !== editor.view.dom) el = el.parentElement;
    if (!el) return;
    try {
      const found = topBlockAt(editor.state.doc, editor.view.posAtDOM(el, 0));
      if (found) setHover(found.index);
    } catch {
      // The pointer is over something the editor does not own.
    }
  };

  // ---- actions on a block ----
  const dispatch = (tr: ReturnType<typeof turnInto>) => {
    if (!editor || !tr) return;
    editor.view.dispatch(tr);
    editor.view.focus();
  };
  const plus = () => {
    if (!editor || !gutterBlock) return;
    const node = editor.state.doc.child(gutterBlock.index);
    const blank = node.type.name === 'paragraph' && node.content.size === 0;
    let tr = null as ReturnType<typeof insertBlockAfter>;
    if (blank) {
      tr = editor.state.tr.insertText('/', gutterBlock.pos + 1);
      tr.setSelection(TextSelection.create(tr.doc, gutterBlock.pos + 2));
    } else {
      tr = insertBlockAfter(editor.state, gutterBlock.pos, 'text', '/');
    }
    if (!tr) return;
    editor.view.dispatch(tr);
    editor.view.focus();
    setPanel(null);
  };

  const handleItems = (pos: number): MenuItem[] => {
    if (!editor) return [];
    const node = topBlockAt(editor.state.doc, pos)?.node;
    const kind = node ? kindOf(node) : 'text';
    const turnable = kind !== 'divider' && kind !== 'picture';
    return [
      { id: 'delete', label: 'Delete', icon: <Icon name="trash" />, onSelect: () => dispatch(deleteBlock(editor.state, pos)) },
      { id: 'duplicate', label: 'Duplicate', icon: <Icon name="duplicate" />, onSelect: () => dispatch(duplicateBlock(editor.state, pos)) },
      {
        id: 'turn',
        label: 'Turn into',
        icon: <Icon name="turn" />,
        disabled: !turnable,
        children: turnIntoOptions.map((option) => ({
          id: option.kind,
          label: option.label,
          icon: blockGlyph(option.kind),
          current: option.kind === kind,
          onSelect: () => dispatch(turnInto(editor.state, pos, option.kind)),
        })),
      },
      { id: 'up', label: 'Move up', icon: <Icon name="up" />, disabled: !canMove(editor.state.doc, pos, -1), onSelect: () => dispatch(moveBlock(editor.state, pos, -1)) },
      { id: 'down', label: 'Move down', icon: <Icon name="moveDown" />, disabled: !canMove(editor.state.doc, pos, 1), onSelect: () => dispatch(moveBlock(editor.state, pos, 1)) },
    ];
  };

  const onPicture = (files: FileList | null) => {
    const file = files?.[0];
    if (fileInput.current) fileInput.current.value = '';
    if (!file || !editor) return;
    if (!pictureTypes.split(',').includes(file.type)) {
      setPictureError('Choose a PNG, JPEG, WebP or GIF picture.');
      return;
    }
    if (file.size > MAX_PICTURE) {
      setPictureError('That picture is larger than 5 MB.');
      return;
    }
    const alt = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'Picture';
    // The resizing code downloads only when a picture is chosen. A page may be at most 1 MB (docsize.ts), so the picture
    // is made smaller first, and it goes in only if the page still fits.
    void Promise.all([import('./pictureresize'), import('./docsize')])
      .then(async ([{ shrinkPicture }, { fitsOnPage }]) => {
        const src = await shrinkPicture(file);
        if (editor.isDestroyed) return;
        const tr = insertPicture(editor.state, src, alt);
        if (!tr) return;
        if (!fitsOnPage(tr.doc.toJSON())) {
          setPictureError('This picture is too large for one page. Try a smaller picture.');
          return;
        }
        setPictureError('');
        editor.view.dispatch(tr);
        editor.view.focus();
      })
      .catch(() => setPictureError("That picture couldn't be added. Try another picture."));
  };

  // ---- bubble actions ----
  const toggleMark = (name: 'bold' | 'italic' | 'underline' | 'strike' | 'highlight') => {
    if (!editor) return;
    const chain = editor.chain().focus();
    if (name === 'bold') chain.toggleBold().run();
    else if (name === 'italic') chain.toggleItalic().run();
    else if (name === 'underline') chain.toggleUnderline().run();
    else if (name === 'strike') chain.toggleStrike().run();
    else chain.toggleHighlight().run();
  };
  const applyLink = (value: string) => {
    if (!editor) return;
    const href = normalizeHref(value);
    if (!href) {
      setLinkError(true);
      return;
    }
    setLinkError(false);
    editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    setPanel(null);
  };
  const onBubbleLink = () => {
    if (!editor) return;
    if (editor.isActive('link')) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      return;
    }
    setLinkError(false);
    setPanel({ kind: 'link' });
  };

  const bubbleButtons = [
    { name: 'bold' as const, label: 'Bold', icon: 'bold' },
    { name: 'italic' as const, label: 'Italic', icon: 'italic' },
    { name: 'underline' as const, label: 'Underline', icon: 'underline' },
    { name: 'strike' as const, label: 'Strikethrough', icon: 'strike' },
    { name: 'highlight' as const, label: 'Highlight', icon: 'highlight' },
  ];

  // ---- the phone's bottom bar and sheets ----
  const phoneRows = (view: Exclude<SheetView, null>): SheetRow[] => {
    if (!editor || !block) return [];
    const close = () => {
      setSheet(null);
      editor.view.focus();
    };
    if (view === 'add') {
      const rows: SheetRow[] = filterBlocks('').map((option) => ({
        id: option.kind,
        label: option.label,
        icon: blockGlyph(option.kind),
        onSelect: () => {
          setSheet(null);
          if (option.kind === 'picture') {
            fileInput.current?.click();
            return;
          }
          const tr = insertBlockAfter(editor.state, block.pos, option.kind);
          if (tr) editor.view.dispatch(tr);
          editor.view.focus();
        },
      }));
      rows.push({ id: 'cueory', label: 'From Cueory', icon: <Icon name="cueory" />, more: true, onSelect: () => setSheet('cueory') });
      return rows;
    }
    if (view === 'turn') {
      const turnable = blockKind !== 'divider' && blockKind !== 'picture';
      return turnIntoOptions.map((option) => ({
        id: option.kind,
        label: option.label,
        icon: blockGlyph(option.kind),
        current: option.kind === blockKind,
        disabled: !turnable,
        onSelect: () => {
          dispatch(turnInto(editor.state, block.pos, option.kind));
          setSheet(null);
        },
      }));
    }
    if (view === 'move') {
      return [
        { id: 'up', label: 'Move up', icon: <Icon name="up" />, disabled: !canMove(editor.state.doc, block.pos, -1), onSelect: () => { dispatch(moveBlock(editor.state, block.pos, -1)); close(); } },
        { id: 'down', label: 'Move down', icon: <Icon name="moveDown" />, disabled: !canMove(editor.state.doc, block.pos, 1), onSelect: () => { dispatch(moveBlock(editor.state, block.pos, 1)); close(); } },
        { id: 'duplicate', label: 'Duplicate', icon: <Icon name="duplicate" />, onSelect: () => { dispatch(duplicateBlock(editor.state, block.pos)); close(); } },
        { id: 'delete', label: 'Delete', icon: <Icon name="trash" />, onSelect: () => { dispatch(deleteBlock(editor.state, block.pos)); close(); } },
      ];
    }
    return [];
  };
  const sheetLabel: Record<Exclude<SheetView, null>, string> = { add: 'Add a block', turn: 'Turn into', move: 'Move', cueory: 'From Cueory' };

  const onTitleKey = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      editor?.chain().focus('start').run();
    }
  };

  const closePanel = () => {
    setPanel(null);
    if (editor && !editor.view.hasFocus()) editor.view.focus();
  };

  return (
    <>
      <div ref={column} className="nb-column" data-empty={empty ? '' : undefined} onPointerMove={onPointerMove} onPointerLeave={() => setHover(null)}>
        <span className="nb-page-icon" aria-hidden="true"><Icon name="notebook" size={22} /></span>
        <h1 className="nb-title-wrap">
          <input
            ref={titleRef}
            className="nb-title"
            aria-label="Page title"
            placeholder="Untitled"
            value={page.title}
            maxLength={120}
            onChange={(event) => onTitle(event.target.value)}
            onKeyDown={onTitleKey}
            onBlur={() => { if (!page.title.trim()) onTitle('Untitled'); }}
          />
        </h1>
        {pictureError ? <p role="alert" className="nb-error">{pictureError}</p> : null}
        <div ref={host} className="nb-host" data-placeholder="Start writing" />

        {!phone && gutterBlock && editor ? (
          <div ref={gutterEl} className="nb-gutter" data-open={panel?.kind === 'handle' ? '' : undefined} onPointerMove={(event) => event.stopPropagation()}>
            <button type="button" className="nb-icon-button" aria-label="Add block below" onMouseDown={(event) => event.preventDefault()} onClick={plus}>
              <Icon name="plus" />
            </button>
            <button
              ref={handleButton}
              type="button"
              className="nb-icon-button"
              aria-label="Block options"
              aria-haspopup="menu"
              aria-expanded={panel?.kind === 'handle'}
              data-pressed={panel?.kind === 'handle' ? '' : undefined}
              onClick={() => setPanel(panel?.kind === 'handle' ? null : { kind: 'handle', pos: gutterBlock.pos })}
            >
              <Icon name="grip" />
            </button>
          </div>
        ) : null}

        {panel?.kind === 'handle' && editor ? (
          <div ref={handleEl} className="nb-floating">
            <Menu
              label="Block options"
              items={handleItems(panel.pos)}
              ignore={handleButton}
              onClose={(reason) => {
                setPanel(null);
                if (reason === 'escape') handleButton.current?.focus();
                else if (reason === 'select') editor.view.focus();
              }}
            />
          </div>
        ) : null}

        {slashOpen ? (
          <div ref={slashEl} className="nb-floating">
            <Menu
              id="nb-slash-menu"
              label="Add a block"
              passive
              items={slashItems}
              activeId={activeSlashId}
              openFlyoutId={slashFlyout ? 'cueory' : null}
              onActive={(id) => {
                setSlashIndex({ query: slashQuery, index: Math.max(0, slashItems.findIndex((item) => item.id === id)) });
                setSlashFlyout(false);
              }}
              onClose={() => editor?.view.focus()}
            />
          </div>
        ) : null}

        {bubbleOpen && editor ? (
          <div
            ref={bubbleEl}
            className="nb-floating nb-bubble"
            role="toolbar"
            aria-label="Format selected text"
            onFocus={() => { window.clearTimeout(blurTimer.current); setBubbleFocus(true); }}
            onBlur={(event) => { if (!bubbleEl.current?.contains(event.relatedTarget as Node | null)) setBubbleFocus(false); }}
          >
            {panel?.kind === 'link' ? (
              <form
                className="nb-link-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  applyLink(linkInput.current?.value ?? '');
                }}
              >
                <input ref={linkInput} className="nb-link-input" type="text" inputMode="url" aria-label="Link address" aria-invalid={linkError} placeholder="Paste a link" autoComplete="off" onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); closePanel(); } }} />
                <button type="submit" className="nb-icon-button" aria-label="Apply link"><Icon name="check" /></button>
                <button type="button" className="nb-icon-button" aria-label="Cancel" onClick={closePanel}><Icon name="close" /></button>
                {linkError ? <span role="alert" className="nb-error nb-link-error">Enter a web or email address.</span> : null}
              </form>
            ) : (
              <>
                <button type="button" className="nb-bubble-turn" aria-label="Turn into" aria-haspopup="menu" aria-expanded={panel?.kind === 'turn'} onMouseDown={(event) => event.preventDefault()} onClick={() => setPanel(panel?.kind === 'turn' ? null : { kind: 'turn' })}>
                  {blockLabel(blockKind)}
                  <Icon name="down" size={16} />
                </button>
                <span className="nb-bubble-rule" aria-hidden="true" />
                {bubbleButtons.map((button) => {
                  const on = editor.isActive(button.name);
                  return (
                    <button key={button.name} type="button" className="nb-icon-button nb-format" aria-label={button.label} aria-pressed={on} onMouseDown={(event) => event.preventDefault()} onClick={() => toggleMark(button.name)}>
                      <Icon name={button.icon} />
                    </button>
                  );
                })}
                <button type="button" className="nb-icon-button nb-format" aria-label="Link" aria-pressed={editor.isActive('link')} onMouseDown={(event) => event.preventDefault()} onClick={onBubbleLink}>
                  <Icon name="link" />
                </button>
              </>
            )}
            {panel?.kind === 'turn' ? (
              <div className="nb-bubble-menu">
                <Menu
                  label="Turn into"
                  passive={false}
                  items={turnIntoOptions.map((option) => ({
                    id: option.kind,
                    label: option.label,
                    icon: blockGlyph(option.kind),
                    current: option.kind === blockKind,
                    onSelect: () => block && dispatch(turnInto(editor.state, block.pos, option.kind)),
                  }))}
                  onClose={(reason) => {
                    setPanel(null);
                    if (reason !== 'outside') editor.view.focus();
                  }}
                />
              </div>
            ) : null}
          </div>
        ) : null}

        <input ref={fileInput} type="file" className="nb-file" accept={pictureTypes} tabIndex={-1} aria-hidden="true" onChange={(event) => onPicture(event.target.files)} />
      </div>

      {phone && editor ? (
        <>
          <div className="nb-tools" role="toolbar" aria-label="Block tools">
            <button type="button" className="nb-tool" onMouseDown={(event) => event.preventDefault()} onClick={() => setSheet('add')}>
              <Icon name="plus" />
              Add
            </button>
            <button type="button" className="nb-tool" onMouseDown={(event) => event.preventDefault()} onClick={() => setSheet('turn')}>
              <Icon name="turn" />
              Turn into
            </button>
            <button type="button" className="nb-tool" onMouseDown={(event) => event.preventDefault()} onClick={() => setSheet('move')}>
              <Icon name="move" />
              Move
            </button>
            <button type="button" className="nb-tool" disabled={!editor.can().undo()} onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().undo().run()}>
              <Icon name="undo" />
              Undo
            </button>
          </div>
          {sheet ? (
            <Sheet
              label={sheetLabel[sheet]}
              rows={sheet === 'cueory' ? [] : phoneRows(sheet)}
              emptyText="Nothing saved yet"
              onBack={sheet === 'cueory' ? () => setSheet('add') : undefined}
              onClose={() => {
                setSheet(null);
                editor.view.focus();
              }}
            />
          ) : null}
        </>
      ) : null}
    </>
  );
}

function topPos(doc: import('@tiptap/pm/model').Node, index: number): number {
  let pos = 0;
  for (let i = 0; i < index; i += 1) pos += doc.child(i).nodeSize;
  return pos;
}
