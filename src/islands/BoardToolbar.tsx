/**
 * The board's drawing tools (the approved render, 18 Dec 2026): one round pencil button that opens a two-column bar. Tools
 * on the left, in order: pen, highlighter, shapes, select, eraser; the right column changes with the tool. A tap on the
 * round button in the dock does the same on a tablet or phone. Every tile is a real button with a name and aria-pressed.
 */
import { useId, type MouseEvent, type ReactNode } from 'react';
import { BoardModel, type HiInkIndex, type HiSizeIndex, type InkIndex, type SizeIndex, type ToolId } from '../lib/math-board/board';
import { LINE_STYLES, LINE_STYLE_NAMES, SHAPE_KINDS, SHAPE_NAMES, type ShapeKind } from '../lib/math-board/shapes';
import { BarGlyph, LineGlyph, ShapeGlyph, type BarIcon } from './BoardToolIcons';

const INK_NAMES = ['Black', 'Blue', 'Red'];
const SIZE_NAMES = ['Thin', 'Medium', 'Thick'];
const HI_NAMES = ['Yellow', 'Green', 'Pink', 'Blue'];
const HI_SIZE_NAMES = ['Narrow', 'Wide'];

const TOOLS: Array<{ id: ToolId; label: string; icon: BarIcon }> = [
  { id: 'pen', label: 'Pen', icon: 'pen' },
  { id: 'hi', label: 'Highlighter', icon: 'hi' },
  { id: 'shape', label: 'Shapes', icon: 'shapes' },
  { id: 'text', label: 'Text', icon: 'pen' },
  { id: 'select', label: 'Select an area', icon: 'select' },
  { id: 'eraser', label: 'Eraser', icon: 'eraser' },
];

/** A tool that covers the question box says, in its name and not in a pop-up, that a second tap hands the page back. */
export const COVERING: readonly ToolId[] = ['hi', 'select', 'eraser'];
export const toolName = (m: BoardModel, id: ToolId, label: string) => (m.tool === id && COVERING.includes(id) ? `${label}, selected; tap again to answer` : label);

function Tile({ label, pressed, onClick, testId, children, keys }: { label: string; pressed: boolean; onClick: (e: MouseEvent<HTMLButtonElement>) => void; testId: string; children: ReactNode; keys?: string }) {
  return (
    <button type="button" className="bt-tile" aria-label={label} aria-pressed={pressed} aria-keyshortcuts={keys} onClick={onClick} data-testid={testId}>{children}</button>
  );
}

export interface ToolbarProps {
  m: BoardModel;
  open: boolean;
  setOpen: (open: boolean) => void;
  /** Runs a change on the model and redraws. */
  act: (fn: () => void) => () => void;
  /** Picks a tool; a second tap on a covering tool hands the page back. */
  chooseTool: (t: ToolId) => () => void;
  /** The keyboard way to make a shape: drop one of this kind on the board and select it. */
  placeShape: (k: ShapeKind) => void;
  /** The keyboard way to start a box of text (Enter on the Text tile). */
  startText: () => void;
}

export default function BoardToolbar({ m, open, setOpen, act, chooseTool, placeShape, startText }: ToolbarProps) {
  const id = useId();
  const tool = m.tool;
  const hasSelection = m.selected.length > 0;
  const right = tool === 'pen' || tool === 'hi' || tool === 'shape' || tool === 'select' || tool === 'eraser';

  return (
    <section
      className="mb-palette"
      aria-label="Writing tools"
      data-open={open ? 'true' : 'false'}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); }
        else if (e.key.toLowerCase() === 'a' && (e.ctrlKey || e.metaKey) && tool === 'select') { e.preventDefault(); act(() => m.selectAll())(); }
      }}
    >
      {open ? null : (
        <button type="button" className="bt-open" aria-label="Open drawing tools" aria-expanded="false" aria-controls={id} data-bt-open="true" data-testid="tools-open" onClick={() => setOpen(true)}>
          <BarGlyph name={tool === 'shape' ? 'shapes' : 'pen'} />
        </button>
      )}
      {open ? (
        <>
          <div className="bt-bar" id={id} data-testid="tools-bar">
            <div className="bt-col" role="group" aria-label="Tools">
              {TOOLS.map((t) => (
                <Tile key={t.id} label={toolName(m, t.id, t.label)} pressed={tool === t.id} onClick={(e) => (t.id === 'text' && e.detail === 0 ? startText() : chooseTool(t.id)())} testId={`tool-${t.id}`} keys={t.id === 'select' && tool === 'select' ? 'Control+A' : undefined}>
                  {t.id === 'text' ? <span className="bt-tt" aria-hidden="true">T<span>t</span></span> : <BarGlyph name={t.icon} />}
                </Tile>
              ))}
            </div>
            {right ? (
              <>
                <div className="bt-rule" aria-hidden="true" />
                <div className="bt-col" role="group" aria-label={tool === 'select' ? 'Selection' : 'Options'}>
                  {tool === 'pen' ? (
                    <>
                      {INK_NAMES.map((n, i) => (<Tile key={n} label={n} pressed={m.ink === i} onClick={act(() => m.setInk(i as InkIndex))} testId={`ink-${i}`}><span className="bt-sw" data-i={i} /></Tile>))}
                      <div className="bt-hr" aria-hidden="true" />
                      {SIZE_NAMES.map((n, i) => (<Tile key={n} label={n} pressed={m.size === i} onClick={act(() => m.setSize(i as SizeIndex))} testId={`size-${i}`}><span className="bt-dot" data-s={i} /></Tile>))}
                    </>
                  ) : null}
                  {tool === 'hi' ? (
                    <>
                      {HI_NAMES.map((n, i) => (<Tile key={n} label={n} pressed={m.hiInk === i} onClick={act(() => m.setHiInk(i as HiInkIndex))} testId={`hl-${i}`}><span className="bt-hl" data-i={i} /></Tile>))}
                      <div className="bt-hr" aria-hidden="true" />
                      {HI_SIZE_NAMES.map((n, i) => (<Tile key={n} label={n} pressed={m.hiSize === i} onClick={act(() => m.setHiSize(i as HiSizeIndex))} testId={`hisize-${i}`}><span className="bt-band" data-s={i} /></Tile>))}
                    </>
                  ) : null}
                  {tool === 'shape' ? (
                    <>
                      {SHAPE_KINDS.map((k) => (<Tile key={k} label={SHAPE_NAMES[k]} pressed={m.shapeKind === k} keys="Enter" onClick={(e) => (e.detail === 0 ? placeShape(k) : act(() => m.setShape(k))())} testId={`shape-${k}`}><ShapeGlyph kind={k} /></Tile>))}
                      <div className="bt-hr" aria-hidden="true" />
                      {LINE_STYLES.map((l) => (<Tile key={l} label={LINE_STYLE_NAMES[l]} pressed={m.lineStyle === l} onClick={act(() => m.setLineStyle(l))} testId={`line-${l}`}><LineGlyph line={l} /></Tile>))}
                    </>
                  ) : null}
                  {tool === 'select' ? (
                    <>
                      <button type="button" className="bt-tile" aria-label="Duplicate" disabled={!hasSelection} onClick={act(() => m.duplicate())} data-testid="sel-duplicate"><BarGlyph name="duplicate" /></button>
                      <button type="button" className="bt-tile" aria-label="Delete" disabled={!hasSelection} onClick={act(() => m.deleteSelection())} data-testid="sel-delete"><BarGlyph name="delete" /></button>
                    </>
                  ) : null}
                  {tool === 'eraser' ? SIZE_NAMES.map((n, i) => (<Tile key={n} label={n} pressed={m.size === i} onClick={act(() => m.setSize(i as SizeIndex))} testId={`size-${i}`}><span className="bt-dot" data-s={i} /></Tile>)) : null}
                </div>
              </>
            ) : null}
          </div>
          <button type="button" className="bt-close" aria-label="Close drawing tools" aria-expanded="true" aria-controls={id} data-testid="tools-close" onClick={() => setOpen(false)}>
            <BarGlyph name="close" />
          </button>
        </>
      ) : null}
    </section>
  );
}
