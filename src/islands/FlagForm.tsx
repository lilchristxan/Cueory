import { Fragment, useCallback, useEffect, useId, useRef, useState } from 'react';
import type { FlagContext } from './flagcontext';
import { tabStops, trappedFocusIndex } from './gamesettings';
import { site } from '../config/site';
import { flagMailto } from '../scripts/footer';
import type { SendResult } from './flagsend';
import { charactersLeft, checkReport, PATIENT_INFO_WARNING, REASONS, reasonInWords, type FlagProblem, type FlagReport, type Reason } from './flag';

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
/** How long "Thanks, we got it." stays up before the dialog closes. */
const THANKS_MS = 1_200;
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
    <a href={flagMailto(site.contactEmail, page, address ?? undefined)} className="underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2">
      {site.contactEmail}
    </a> and we'll read it. Your message will name the page you were on.
    </p>
    <p className="mt-2 text-sm text-ink" data-testid="flag-patient-warning">{sentence(PATIENT_INFO_WARNING)}</p>
  </div>;
}

function ReportForm({ page, itemId, itemVersionId, signedIn, send, onOpen, variant = 'text', buildId }: Props) {
  const icon = variant === 'icon';
  const id = useId();
  const dialogId = `${id}-dialog`, titleId = `${id}-title`, commentId = `${id}-comment`, countId = `${id}-count`, warningId = `${id}-patient-warning`;
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<Reason | undefined>();
  const [comment, setComment] = useState('');
  const [problems, setProblems] = useState<FlagProblem[]>([]);
  const [pending, setPending] = useState(false);
  const [thanks, setThanks] = useState(false);
  /** The refusal or failure line shown inside the dialog (and announced), kept until the next send. */
  const [announcement, setAnnouncement] = useState('');
  const [preview, setPreview] = useState<{ url: string | null; context: FlagContext; rows: Array<{ label: string; value: string }> } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null), dialog = useRef<HTMLDialogElement>(null);
  const commentBox = useRef<HTMLTextAreaElement>(null);
  const busy = useRef(false), isOpen = useRef(false), mounted = useRef(false), closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const buildFor = buildId ?? import.meta.env.PUBLIC_BUILD_ID as string | undefined;

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; if (closeTimer.current) clearTimeout(closeTimer.current); }; }, []);

  /** Reads what a report would carry right now. Local only: nothing is stored or sent until the student sends. */
  const read = useCallback(async () => {
    // Loaded only now, so the footer's flag costs nothing until a student opens it.
    const [{ buildFlagContext, describeFlagContext, readFlagEnvironment }, { flagPageUrl }] = await Promise.all([import('./flagcontext'), import('./flagpageurl')]);
    const context = buildFlagContext(readFlagEnvironment(window, signedIn === true, buildFor));
    return { url: flagPageUrl(window.location.href), context, rows: describeFlagContext(context) };
  }, [signedIn, buildFor]);

  // A modal <dialog>: the page behind it is inert and dimmed, Escape asks it to cancel, and focus starts in the textbox.
  useEffect(() => {
    const node = dialog.current;
    if (!open || !node) return;
    if (!node.open) node.showModal();
    void read().then(value => { if (mounted.current) setPreview(value); });
    (signedIn ? commentBox.current : node.querySelector<HTMLElement>('a[href], button'))?.focus();
  }, [open, signedIn, read]);

  // On a phone the on-screen keyboard covers the bottom of the layout viewport: keep the dialog (and so the send button)
  // inside what is actually visible.
  useEffect(() => {
    const node = dialog.current, viewport = window.visualViewport;
    if (!open || !node || !viewport) return;
    const fit = () => {
      node.style.setProperty('--flag-visible-height', `${Math.max(240, viewport.height - 24)}px`);
      if (viewport.offsetTop > 0) node.style.setProperty('--flag-visible-top', `${viewport.offsetTop + 12}px`);
      else node.style.removeProperty('--flag-visible-top');
    };
    fit();
    viewport.addEventListener('resize', fit); viewport.addEventListener('scroll', fit);
    return () => { viewport.removeEventListener('resize', fit); viewport.removeEventListener('scroll', fit); };
  }, [open]);

  const show = useCallback((source: HTMLElement) => {
    opener.current = source;
    if (isOpen.current) return;
    setAnnouncement(''); setProblems([]); setThanks(false); isOpen.current = true; setOpen(true); onOpen?.();
  }, [onOpen]);
  useEffect(() => {
    if (!icon) return;
    const openFromGame = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[data-game-flag]') : null;
      if (!link) return;
      event.preventDefault();
      show(link);
    };
    document.addEventListener('click', openFromGame);
    return () => document.removeEventListener('click', openFromGame);
  }, [icon, show]);

  /** X, Escape and the thank-you timer all end here. Closing never sends. */
  const close = () => {
    if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null; }
    isOpen.current = false;
    try { dialog.current?.close(); } catch { /* already closed */ }
    setOpen(false); setThanks(false);
    (opener.current?.isConnected ? opener.current : trigger.current)?.focus();
  };
  const error = (field: FlagProblem['field']) => problems.find(problem => problem.field === field);
  const errorId = (field: FlagProblem['field']) => `${id}-${field}-error`;
  const problemText = (field: FlagProblem['field']) => error(field) && <p id={errorId(field)} className="mt-2 text-sm text-ink">{sentence(error(field)!.message)}</p>;

  const ready = signedIn === true && reason !== undefined && (reason !== 'other' || comment.trim() !== '') && !pending && !thanks;

  const submit = async () => {
    if (busy.current || !signedIn) return;
    const now = await read();
    const checked = checkReport({
      page, itemId, itemVersionId, reason, comment,
      ...(now.url ? { pageUrl: now.url } : {}), context: now.context,
    });
    if (!checked.ok) { setProblems(checked.problems); return; }
    setProblems([]); setAnnouncement(''); busy.current = true; setPending(true);
    let result: SendResult;
    try { result = await send(checked.report); } catch { result = 'failed'; }
    if (!mounted.current) return;
    busy.current = false; setPending(false);
    if (result === 'sent') {
      setReason(undefined); setComment(''); setProblems([]);
      setThanks(true);
      setAnnouncement('Thanks, we got it.');
      closeTimer.current = setTimeout(() => { closeTimer.current = null; if (isOpen.current) close(); }, THANKS_MS);
    } else if (typeof result === 'object') setAnnouncement(sentence(result.message));
    else setAnnouncement(result === 'too-many' ? "You've sent a few reports this hour. Please try again later." : "It didn't send. Please try again.");
  };

  const trapTab = (event: React.KeyboardEvent<HTMLDialogElement>) => {
    if (event.key !== 'Tab') return;
    const all = [...event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)].map(element => ({
      element, type: (element as HTMLInputElement).type, name: (element as HTMLInputElement).name, checked: (element as HTMLInputElement).checked,
    }));
    const stops = tabStops(all).map(stop => stop.element);
    const target = trappedFocusIndex(stops.length, stops.indexOf(document.activeElement as HTMLElement), event.shiftKey);
    if (target === undefined) return;
    event.preventDefault();
    stops[target]?.focus();
  };

  const summary = preview?.rows ?? [];
  const failed = announcement !== '' && !thanks;

  return <div className={icon ? 'relative text-ink' : 'max-w-full text-ink'} data-testid="flag-form">
    <button ref={trigger} type="button" aria-expanded={open} aria-controls={dialogId} aria-haspopup="dialog"
      className={icon ? 'inline-flex size-12 items-center justify-center rounded-pill text-ink hover:bg-surface' : control}
      aria-label={icon ? 'flag or comment' : undefined}
      onClick={event => open ? close() : show(event.currentTarget)}>
      {icon
        ? <svg viewBox="0 0 24 24" className="size-6" aria-hidden="true" focusable="false">
            <path d="M5 21V4M5 4h12l-3 4.5 3 4.5H5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        : 'flag or comment'}
    </button>
    {open && <dialog ref={dialog} id={dialogId} aria-labelledby={titleId} data-testid="flag-dialog"
      className="fixed m-auto mb-auto mt-(--flag-visible-top) flex max-h-(--flag-visible-height) w-(--container-flag-dialog) flex-col overflow-hidden [&:not([open])]:hidden rounded-md border border-line bg-page p-0 text-ink shadow-lift backdrop:bg-(--flag-dim) sm:my-auto"
      onCancel={event => { event.preventDefault(); close(); }}
      onKeyDown={trapTab}>
      <h2 id={titleId} className="shrink-0 py-3 pl-4 pr-14 text-lg font-medium">Flag or comment</h2>
      <button type="button" aria-label="Close" onClick={close}
        className="absolute right-1 top-1 inline-flex size-11 items-center justify-center rounded-pill text-ink hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2">
        <svg viewBox="0 0 24 24" className="size-6" aria-hidden="true" focusable="false">
          <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      </button>
      {signedIn === null ? <p className="px-4 pb-4 text-ink">Checking your account…</p> : !signedIn ? <div className="overflow-y-auto px-4 pb-4"><SignedOutReportHelp page={page} /></div> : <form noValidate className="flex min-h-0 flex-1 flex-col"
        onSubmit={event => { event.preventDefault(); if (ready) void submit(); }}>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-3">
          <label htmlFor={commentId} className="block">Your comment ({reason === 'other' ? 'required' : 'optional'})</label>
          <p id={warningId} className="mt-1 text-sm text-ink" data-testid="flag-patient-warning">{sentence(PATIENT_INFO_WARNING)}</p>
          <textarea ref={commentBox} id={commentId} value={comment} onChange={event => setComment(event.target.value)} required={reason === 'other'}
            readOnly={pending} maxLength={1_000} rows={4}
            onKeyDown={event => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); if (ready) void submit(); } }}
            aria-invalid={error('comment') ? true : undefined} aria-describedby={[warningId, countId, error('comment') ? errorId('comment') : ''].filter(Boolean).join(' ')}
            className="mt-2 block min-h-11 w-full max-w-full rounded-md border border-control bg-page p-3 text-ink" />
          <p id={countId} className="mt-2 text-sm text-ink-soft">{charactersLeft(comment).toLocaleString('en-US')} characters left</p>
          {problemText('comment')}
          <fieldset disabled={pending || thanks} className="mt-4" aria-describedby={error('reason') ? errorId('reason') : undefined}>
            <legend className="font-medium">What's wrong?</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {REASONS.map(value => <label key={value} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-pill border border-control px-3 py-2">
                <input type="radio" name={`${id}-reason`} value={value} checked={reason === value}
                  onChange={() => setReason(value)} aria-invalid={error('reason') ? true : undefined} className="size-5 shrink-0 accent-ink" />
                <span>{sentence(reasonInWords(value))}</span>
              </label>)}
            </div>
            {problemText('reason')}
          </fieldset>
          <details className="mt-4 text-sm" onToggle={event => { if ((event.currentTarget as HTMLDetailsElement).open) void read().then(setPreview); }}>
            <summary className="list-item min-h-11 cursor-pointer list-inside py-2.5 font-medium">What we send</summary>
            <div data-testid="flag-what-we-send" className="wrap-anywhere pb-2">
              <p className="text-ink-soft">We save the page you're on and these details with your report, to fix problems.</p>
              <dl className="mt-2 grid grid-cols-(--flag-dl-columns) gap-x-3 gap-y-1">
                <dt className="font-medium">Page address</dt><dd data-testid="flag-page-url" className="break-all">{preview?.url ?? 'Not available'}</dd>
                {itemId !== undefined && <><dt className="font-medium">Item</dt><dd className="break-all">{itemId}</dd></>}
                {itemVersionId !== undefined && <><dt className="font-medium">Item version</dt><dd className="break-all">{itemVersionId}</dd></>}
                {summary.map(row => <Fragment key={row.label}><dt className="font-medium">{row.label}</dt><dd>{row.value}</dd></Fragment>)}
              </dl>
              <p className="mt-2 text-ink-soft">Nothing else: no location, page contents or email address.</p>
            </div>
          </details>
          {problemText('pageUrl')}{problemText('context')}{problemText('page')}{problemText('itemId')}{problemText('itemVersionId')}
        </div>
        <div className="flex shrink-0 items-center gap-3 border-t border-line px-4 py-2">
          {failed
            ? <p role="alert" data-testid="flag-visible-result" className="min-w-0 flex-1 text-sm text-ink">{announcement}</p>
            : <p role="status" data-testid="flag-visible-result" className="min-w-0 flex-1 text-sm text-ink">{announcement}</p>}
          <button type="submit" aria-label="Send" disabled={!ready}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-pill bg-button text-on-button hover:bg-button-hover disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2">
            <svg viewBox="0 0 24 24" className="size-6" aria-hidden="true" focusable="false">
              <path d="M21 3L10 14M21 3l-7 18-4-7-7-4 18-7z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </form>}
    </dialog>}
    <p aria-live="polite" aria-atomic="true" data-testid="flag-result" className="sr-only">{announcement}</p>
  </div>;
}
