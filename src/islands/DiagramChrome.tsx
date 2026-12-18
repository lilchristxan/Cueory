import { Icon } from './DiagramIcons';
import {
  KIND_NAMES, PICKER_SWATCHES, RAIL_KINDS, SWATCH_NAMES, outline, shapeById, swatchOf,
  type ArrowEnd, type Diagram, type Selection, type ShapeKind, type Swatch,
} from './diagram';

export interface Controls {
  swatch: Swatch | undefined; dashed: boolean; head: ArrowEnd;
  onSwatch: (s: Swatch) => void; onDashed: () => void; onHead: () => void;
}

export function currentSwatch(d: Diagram, sel: Selection): Swatch | undefined {
  if (!sel) return undefined;
  if (sel.type === 'shape') { const s = shapeById(d, sel.id); return s ? swatchOf(s) : undefined; }
  return d.links.find((l) => l.id === sel.id)?.swatch;
}

/** The colour chips, line style and arrow end. Shared by the floating bar, the phone sheet and the format panel. */
export function FormatControls({ c, divider = true }: { c: Controls; divider?: boolean }) {
  return (
    <>
      {PICKER_SWATCHES.map((sw) => (
        <button key={sw} type="button" className="dg-swatch" data-swatch={sw} aria-label={SWATCH_NAMES[sw]} aria-pressed={c.swatch === sw} onClick={() => c.onSwatch(sw)}>
          <span />
        </button>
      ))}
      {divider && <div className="dg-divider" aria-hidden="true" />}
      <button type="button" className="dg-btn" aria-label="Line style, dashed" aria-pressed={c.dashed} onClick={c.onDashed}><Icon name="dashed" /></button>
      <button type="button" className="dg-btn" aria-label={`Arrow end, ${c.head === 'none' ? 'none' : c.head}`} onClick={c.onHead}><Icon name={`arrow-${c.head}`} /></button>
    </>
  );
}

export function Rail({ tool, onTool, onAdd }: { tool: 'select' | 'connect'; onTool: (t: 'select' | 'connect') => void; onAdd: (k: ShapeKind) => void }) {
  return (
    <div className="dg-rail" role="toolbar" aria-label="Shapes" aria-orientation="vertical">
      <button type="button" className="dg-btn" aria-label="Select" aria-pressed={tool === 'select'} onClick={() => onTool('select')}><Icon name="select" /></button>
      <button type="button" className="dg-btn" aria-label="Connector" aria-pressed={tool === 'connect'} onClick={() => onTool(tool === 'connect' ? 'select' : 'connect')}><Icon name="connect" /></button>
      <hr aria-hidden="true" />
      {RAIL_KINDS.map((k) => (
        <button key={k} type="button" className="dg-btn" aria-label={KIND_NAMES[k]} onClick={() => onAdd(k)}><Icon name={k} /></button>
      ))}
    </div>
  );
}

interface ToolbarProps {
  tool: 'select' | 'connect'; canUndo: boolean; sheet: string;
  onAdd: () => void; onConnect: () => void; onText: () => void; onUndo: () => void; onMore: () => void;
}
export function PhoneToolbar({ tool, canUndo, sheet, onAdd, onConnect, onText, onUndo, onMore }: ToolbarProps) {
  const item = (label: string, icon: string, onClick: () => void, extra: { pressed?: boolean; disabled?: boolean } = {}) => (
    <button type="button" className="dg-tool" aria-label={label} aria-pressed={extra.pressed} disabled={extra.disabled} onClick={onClick}>
      <Icon name={icon} size={22} /><span>{label}</span>
    </button>
  );
  return (
    <div className="dg-toolbar" role="toolbar" aria-label="Tools">
      {item('Add shape', 'add', onAdd, { pressed: sheet === 'add' ? true : undefined })}
      {item('Connect', 'connect', onConnect, { pressed: tool === 'connect' })}
      {item('Text', 'text', onText)}
      {item('Undo', 'undo', onUndo, { disabled: !canUndo })}
      {item('More', 'more', onMore, { pressed: sheet === 'more' ? true : undefined })}
    </div>
  );
}

export interface SheetItem { label: string; icon: string; onClick: React.MouseEventHandler<HTMLButtonElement>; pressed?: boolean; disabled?: boolean; href?: string }
export function Sheet({ label, items, children }: { label: string; items?: SheetItem[]; children?: React.ReactNode }) {
  return (
    <div className="dg-sheet" role="dialog" aria-label={label}>
      <div className="dg-grabber" aria-hidden="true" />
      {items && (
        <div className="dg-sheet-grid">
          {items.map((it) => it.href ? (
            <a key={it.label} className="dg-sheet-btn" href={it.href}><Icon name={it.icon} /><span>{it.label}</span></a>
          ) : (
            <button key={it.label} type="button" className="dg-sheet-btn" aria-pressed={it.pressed} disabled={it.disabled} onClick={it.onClick}>
              <Icon name={it.icon} /><span>{it.label}</span>
            </button>
          ))}
        </div>
      )}
      {children}
    </div>
  );
}

interface PanelProps {
  diagram: Diagram; selection: Selection; controls: Controls | null; text: string | null; onText: (v: string) => void;
  onSelect: (s: Selection) => void; onClose: () => void; onTemplates: React.MouseEventHandler<HTMLButtonElement>; actions: SheetItem[];
}
export function Panel({ diagram, selection, controls, text, onText, onSelect, onClose, onTemplates, actions }: PanelProps) {
  const list = outline(diagram);
  const picked = (type: 'shape' | 'link', id: string) => selection?.type === type && selection.id === id;
  return (
    <aside className="dg-panel" aria-label="Format panel">
      <div className="dg-panel-head">
        <h2>Format</h2>
        <button type="button" className="dg-btn" aria-label="Close format panel" onClick={onClose}><Icon name="close" /></button>
      </div>
      {selection && controls ? (
        <>
          {text !== null && (
            <label className="dg-field">Text<input type="text" value={text} maxLength={200} onChange={(e) => onText(e.target.value)} /></label>
          )}
          <div className="dg-panel-row"><FormatControls c={controls} divider={false} /></div>
          <div className="dg-panel-row">
            {actions.map((a) => (
              <button key={a.label} type="button" className="dg-action" disabled={a.disabled} onClick={a.onClick}><Icon name={a.icon} size={20} />{a.label}</button>
            ))}
          </div>
        </>
      ) : <p className="dg-empty">Nothing selected</p>}
      <button type="button" className="dg-action" onClick={onTemplates}><Icon name="template" size={20} />Start from a template</button>
      <h2>Outline</h2>
      {list.shapes.length === 0 ? <p className="dg-empty">No shapes yet</p> : (
        <ul className="dg-list" aria-label="Shapes">
          {list.shapes.map((s) => (
            <li key={s.id}><button type="button" aria-pressed={picked('shape', s.id)} onClick={() => onSelect({ type: 'shape', id: s.id })}>{s.label}</button></li>
          ))}
        </ul>
      )}
      {list.links.length > 0 && (
        <ul className="dg-list" aria-label="Links">
          {list.links.map((l) => (
            <li key={l.id}><button type="button" aria-pressed={picked('link', l.id)} onClick={() => onSelect({ type: 'link', id: l.id })}>{l.label}</button></li>
          ))}
        </ul>
      )}
    </aside>
  );
}

/** The same outline as plain text for screen readers, while the panel is closed. */
export function OutlineText({ diagram }: { diagram: Diagram }) {
  const list = outline(diagram);
  return (
    <ul className="dg-sr" aria-label="Diagram outline">
      {list.shapes.map((s) => <li key={s.id}>{s.label}</li>)}
      {list.links.map((l) => <li key={l.id}>{l.label}</li>)}
    </ul>
  );
}
