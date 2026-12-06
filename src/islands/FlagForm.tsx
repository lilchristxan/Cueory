import { lazy, Suspense, useCallback, useEffect, useId, useRef, useState } from 'react';
import { fitToVisualViewport } from './flagviewport';
import { site } from '../config/site';
import { flagMailto } from '../scripts/footer';
import type { SendResult } from './flagsend';
import { PATIENT_INFO_WARNING, type FlagReport, type Reason } from './flag';

interface Props {
  page: string;
  itemId?: string;
  itemVersionId?: string;
  /** null while the browser's session is still being checked. */
  signedIn: boolean | null;
  send: (report: FlagReport) => Promise<SendResult>;
  /** Called when the student opens the form, so a session check that hasn't started yet starts now. */
  onOpen?: () => void;
  /** 'icon': the footer's flag icon opens the form in a panel above the bar (Task 115). */
  variant?: 'text' | 'icon';
  /** Kept for the callers that pass it; the form is now a centred dialog, so it no longer decides where a panel opens. */
  opens?: 'up' | 'down';
  /** The build the page came from (shown to the student and sent with the report). */
  buildId?: string;
}
const control = 'min-h-11 min-w-11 rounded-md border border-control px-4 py-2 text-ink disabled:opacity-50';
const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
/** The report form itself loads the first time the dialog opens (or the button is hovered, focused or pressed), so the button on every page stays small. */
const loadBody = () => import('./FlagBody');
const FlagBody = lazy(loadBody);
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * A changed page, item or account starts a fresh form before it can render another report's draft. The first session
 * check finishing (null to signed in or out) is not a change of account, so a panel opened while it ran stays open.
 * Neither is signing in after being signed out: the signed-out panel has no draft, so an open panel simply shows the form.
 */
export default function FlagForm(props: Props) {
  const account = useRef<{ known: boolean | null; changes: number }>({ known: null, changes: 0 });
  if (props.signedIn !== null) {
    if (account.current.known === true && !props.signedIn) account.current.changes += 1;
    account.current.known = props.signedIn;
  }
  return <ReportForm key={JSON.stringify([props.page, props.itemId, props.itemVersionId, account.current.changes])} {...props} />;
}


/** A signed-out student can still report a problem by email while accounts are being set up. The email names this page. */
export function SignedOutReportHelp({ page = '/' }: { page?: string }) {
  const [address, setAddress] = useState<string | null>(null);
  useEffect(() => { void import('./flagpageurl').then(({ flagPageUrl }) => setAddress(flagPageUrl(window.location.href))); }, []);
  return <div className="wrap-anywhere">
    <p className="text-ink">
    Email us at{' '}
    <a href={flagMailto(site.contactEmail, page, address ?? undefined)} className="underline underline-offset-4">
      {site.contactEmail}
    </a> and we'll read it. Your message will name the page you were on.
    </p>
    <p className="mt-2 text-sm text-ink" data-testid="flag-patient-warning">{sentence(PATIENT_INFO_WARNING)}</p>
  </div>;
}

function ReportForm({ page, itemId, itemVersionId, signedIn, send, onOpen, variant = 'text', buildId }: Props) {
  const icon = variant === 'icon';
  const id = useId();
  const dialogId = `${id}-dialog`, titleId = `${id}-title`;
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<Reason | undefined>();
  const [comment, setComment] = useState('');
  /** A copy of the dialog's status line for sighted tests, hidden from screen readers (the dialog's own line is the live region). */
  const [result, setResult] = useState('');
  const trigger = useRef<HTMLButtonElement>(null), dialog = useRef<HTMLDialogElement>(null);
  const isOpen = useRef(false), downOnBackdrop = useRef(false), opener = useRef<HTMLElement | null>(null);

  // A modal <dialog>: the page behind it is inert and dimmed, Escape asks it to cancel, and focus starts in the textbox
  // (the form focuses it when it loads; the signed-out and checking states focus their first control here).
  useEffect(() => {
    const node = dialog.current;
    if (!open || !node) return;
    if (!node.open) node.showModal();
    if (signedIn !== true) node.querySelector<HTMLElement>('a[href], button')?.focus();
  }, [open, signedIn]);

  // A phone keyboard that overlays the page shrinks the visual viewport, not the layout one: keep the whole dialog (send icon included) inside what is visible.
  useEffect(() => {
    const node = dialog.current, viewport = window.visualViewport;
    if (!open || !node || !viewport) return;
    return fitToVisualViewport(node, viewport);
  }, [open, signedIn]);

  const show = useCallback((source: HTMLElement) => {
    opener.current = source;
    if (isOpen.current) return;
    setResult(''); isOpen.current = true; setOpen(true); onOpen?.();
  }, [onOpen]);
  /** X, Escape and the thank-you timer all end here. Closing never sends. */
  const close = useCallback(() => {
    isOpen.current = false;
    try { dialog.current?.close(); } catch { /* already closed */ }
    setOpen(false);
    (opener.current?.isConnected ? opener.current : trigger.current)?.focus();
  }, []);
  // The page's own flag links (data-game-flag) report whether the form is open.
  useEffect(() => {
    if (!icon) return;
    for (const link of document.querySelectorAll('a[data-game-flag]')) {
      link.setAttribute('aria-expanded', open ? 'true' : 'false');
      link.setAttribute('aria-controls', dialogId);
    }
  }, [icon, open, dialogId]);
  useEffect(() => {
    if (!icon) return;
    const openFromGame = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[data-game-flag]') : null;
      if (!link) return;
      event.preventDefault();
      // A second press on the same flag closes the form without sending anything.
      if (isOpen.current) close(); else show(link);
    };
    document.addEventListener('click', openFromGame);
    return () => document.removeEventListener('click', openFromGame);
  }, [icon, show, close]);

  /** True when a pointer event landed on the dimmed area: the dialog itself is the target, but outside its box. */
  const onBackdrop = (event: React.MouseEvent<HTMLDialogElement>) => {
    const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
    return event.target === event.currentTarget && (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom);
  };

  // Keep Tab inside the dialog: from the last stop it goes to the first, and Shift+Tab from the first goes to the last.
  // A radio group is one stop: its checked radio, or its first when none is checked.
  const trapTab = (event: React.KeyboardEvent<HTMLDialogElement>) => {
    if (event.key !== 'Tab') return;
    const all = [...event.currentTarget.querySelectorAll<HTMLInputElement>(FOCUSABLE)];
    const group = (el: HTMLInputElement) => all.filter(o => o.type === 'radio' && o.name === el.name);
    const stops = all.filter(el => el.type !== 'radio' || (group(el).find(o => o.checked) ?? group(el)[0]) === el);
    const last = stops.length - 1, at = stops.indexOf(document.activeElement as HTMLInputElement);
    const target = event.shiftKey && at === 0 ? last : !event.shiftKey && at === last ? 0 : -1;
    if (target < 0) return;
    event.preventDefault();
    stops[target]?.focus();
  };

  return <div className={icon ? 'relative text-ink' : 'max-w-full text-ink'} data-testid="flag-form">
    <button ref={trigger} type="button" aria-expanded={open} aria-controls={dialogId}
      className={icon ? 'inline-flex size-12 items-center justify-center rounded-pill text-ink hover:bg-surface' : control}
      aria-label={icon ? 'flag or comment' : undefined}
      onPointerEnter={() => void loadBody()} onFocus={() => void loadBody()}
      onClick={event => open ? close() : show(event.currentTarget)}>
      {icon
        ? <svg viewBox="0 0 24 24" className="size-6" aria-hidden="true" focusable="false">
            <path d="M5 21V4M5 4h12l-3 4.5 3 4.5H5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        : 'flag or comment'}
    </button>
    {open && <dialog ref={dialog} id={dialogId} aria-labelledby={titleId} data-testid="flag-dialog"
      className="fixed m-auto mb-auto mt-3 flex max-h-(--height-flag-dialog) w-(--container-flag-dialog) flex-col overflow-hidden [&:not([open])]:hidden rounded-md border border-line bg-page p-0 text-ink shadow-lift translate-y-(--flag-visible-top) backdrop:bg-(--flag-dim) sm:my-auto"
      onCancel={event => { event.preventDefault(); close(); }}
      // A tap on the dimmed area closes it like the X, but only when the press and the release are both there (not a text selection dragged out of the box).
      onPointerDown={event => { downOnBackdrop.current = onBackdrop(event); }}
      onClick={event => { const both = downOnBackdrop.current && onBackdrop(event); downOnBackdrop.current = false; if (both) close(); }}
      onKeyDown={trapTab}>
      <h2 id={titleId} className="shrink-0 py-3 pl-4 pr-14 text-lg font-medium">Flag or comment</h2>
      <button type="button" aria-label="Close" onClick={close}
        className="absolute right-1 top-1 inline-flex size-11 items-center justify-center rounded-pill text-ink hover:bg-surface">
        <svg viewBox="0 0 24 24" className="size-6" aria-hidden="true" focusable="false">
          <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      </button>
      {signedIn === null ? <p className="px-4 pb-4 text-ink">Checking your account…</p> : !signedIn ? <div className="overflow-y-auto px-4 pb-4"><SignedOutReportHelp page={page} /></div>
        : <Suspense fallback={null}>
            <FlagBody idBase={id} page={page} itemId={itemId} itemVersionId={itemVersionId} send={send} buildId={buildId}
              reason={reason} setReason={setReason} comment={comment} setComment={setComment} onDone={close} onAnnounce={setResult} />
          </Suspense>}
    </dialog>}
    <p aria-hidden="true" data-testid="flag-result" className="sr-only">{result}</p>
  </div>;
}
