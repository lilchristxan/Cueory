import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Icon } from './DiagramIcons';
import { TEMPLATES, type Template } from './diagramtemplates';

/** The small drawings on the template cards, copied from the approved "Start from a template" rendering (320 x 168). */
function Thumb({ id }: { id: Template['id'] }) {
  switch (id) {
    case 'blank':
      return (<><rect x="120" y="54" width="80" height="60" rx="10" strokeDasharray="6 6" /><path d="M160 74v20M150 84h20" /></>);
    case 'concept-map':
      return (<><rect x="120" y="62" width="80" height="44" rx="12" className="dg-t-fill" /><rect x="24" y="16" width="70" height="34" rx="10" /><rect x="226" y="16" width="70" height="34" rx="10" /><rect x="24" y="118" width="70" height="34" rx="10" /><rect x="226" y="118" width="70" height="34" rx="10" /><path d="M94 40L122 66M226 40L198 66M94 128L122 102M226 128L198 102" /></>);
    case 'flowchart':
      return (<><rect x="124" y="8" width="72" height="26" rx="13" className="dg-t-copper" stroke="none" /><path d="M160 34v14" /><polygon points="155,46 160,53 165,46" className="dg-t-solid" /><rect x="124" y="54" width="72" height="30" rx="6" /><path d="M160 84v12" /><polygon points="155,94 160,101 165,94" className="dg-t-solid" /><path d="M160 102l34 28-34 28-34-28z" className="dg-t-bronze" /><path d="M194 130h40" /><polygon points="237,125 244,130 237,135" className="dg-t-solid" /><rect x="246" y="114" width="60" height="32" rx="6" /></>);
    case 'cause-and-effect':
      return (<><rect x="8" y="64" width="62" height="40" rx="8" /><rect x="92" y="64" width="62" height="40" rx="8" /><rect x="176" y="64" width="62" height="40" rx="8" /><rect x="260" y="64" width="52" height="40" rx="8" /><path d="M70 84h14" /><polygon points="83,79 90,84 83,89" className="dg-t-solid" /><path d="M154 84h14" /><polygon points="167,79 174,84 167,89" className="dg-t-solid" /><path d="M238 84h14" /><polygon points="251,79 258,84 251,89" className="dg-t-solid" /></>);
    case 'compare':
      return (<><rect x="40" y="20" width="240" height="128" rx="8" /><path d="M40 52h240M40 84h240M40 116h240M120 20v128M200 20v128" /><rect x="40" y="20" width="240" height="32" rx="8" className="dg-t-fill" /></>);
    case 'care-plan':
      return (<><rect x="60" y="12" width="200" height="34" rx="8" className="dg-t-fill" /><path d="M160 46v14" /><path d="M60 66h200M60 60h0" /><rect x="24" y="76" width="82" height="72" rx="8" /><rect x="119" y="76" width="82" height="72" rx="8" /><rect x="214" y="76" width="82" height="72" rx="8" /><path d="M160 46v20M65 66v10M160 66v10M255 66v10" /></>);
  }
}

interface Props { parent: string; title: string; backHref: string; phone: boolean; modal: boolean; onCancel: () => void; onUse: (t: Template) => void }

export function TemplateChooser({ parent, title, backHref, phone, modal, onCancel, onUse }: Props) {
  const [picked, setPicked] = useState<Template['id']>('blank');
  const chosen = TEMPLATES.find((t) => t.id === picked)!;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const initialFocusRef = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!modal || !dialog) return;
    // A reopened chooser is a true modal; the whole document behind it must be inert.
    dialog.showModal();
    initialFocusRef.current?.focus({ preventScroll: true });
    return () => { if (dialog.open) dialog.close(); };
  }, [modal]);

  const keepTabFocus = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key !== 'Tab') return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const focusable = dialog.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), [tabindex]:not([tabindex="-1"])');
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const content = (
    <>
      <header className="dg-bar">
        <a className="dg-btn" href={backHref} aria-label="Back to lesson"><Icon name="back" /></a>
        {phone ? <p className="dg-title">{title}</p> : (
          <nav className="dg-crumb" aria-label="Breadcrumb"><span>{parent}</span><span aria-hidden="true">/</span><span aria-current="page">Organizer</span></nav>
        )}
      </header>
      <div className="dg-chooser-scroll">
        <div className="dg-chooser-body">
          <h2 id="dg-chooser-title" className="dg-chooser-title">Start from a template</h2>
          <div className="dg-chooser-grid">
            {TEMPLATES.map((t) => (
              <button ref={t.id === 'blank' ? initialFocusRef : undefined} key={t.id} type="button" className="dg-card" aria-pressed={picked === t.id} onClick={() => setPicked(t.id)}>
                <span className="dg-thumb">
                  <svg aria-hidden="true" focusable="false" width="100%" height="100%" viewBox="0 0 320 168" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <Thumb id={t.id} />
                  </svg>
                </span>
                <span className="dg-card-label">
                  <span>{t.name}</span>
                  {picked === t.id && <span className="dg-card-check" aria-hidden="true"><Icon name="check" size={18} stroke={2.6} /></span>}
                </span>
              </button>
            ))}
          </div>
          <div className="dg-chooser-actions">
            <button type="button" className="dg-big" onClick={onCancel}>Cancel</button>
            <button type="button" className="dg-big" data-primary onClick={() => onUse(chosen)}>Use template<Icon name="arrow" size={20} stroke={2.2} /></button>
          </div>
        </div>
      </div>
    </>
  );

  // The first visit is a page screen, not a modal: leave the skip link and footer reachable.
  return modal ? (
    <dialog ref={dialogRef} className="dg-chooser" aria-modal="true" aria-labelledby="dg-chooser-title"
      onKeyDown={keepTabFocus} onCancel={(event) => { event.preventDefault(); onCancel(); }}>
      {content}
    </dialog>
  ) : (
    <section className="dg-chooser" aria-labelledby="dg-chooser-title">{content}</section>
  );
}
