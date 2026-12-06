import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import type { FlagContext } from './flagcontext';
import type { SendResult } from './flagsend';
import { charactersLeft, checkReport, REASONS, reasonInWords, PATIENT_INFO_WARNING, type FlagProblem, type FlagReport, type Reason } from './flag';

/** How long "Thanks, we got it." stays up before the dialog closes. */
const THANKS_MS = 1_200;
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

interface Props {
  idBase: string;
  page: string;
  itemId?: string;
  itemVersionId?: string;
  send: (report: FlagReport) => Promise<SendResult>;
  buildId?: string;
  reason: Reason | undefined;
  setReason: (reason: Reason | undefined) => void;
  comment: string;
  setComment: (comment: string) => void;
  /** The thank-you timer ends here. The shell's X and Escape close without it. */
  onDone: () => void;
  /** Mirrors the status line to the shell. */
  onAnnounce: (text: string) => void;
}

/**
 * The signed-in report form inside the flag dialog. It lives in its own file so the footer's flag button (on every page)
 * ships only the button and the dialog's frame; this part, with the report checks and the device-details list, loads
 * the first time the dialog opens (or when the button is hovered, focused or pressed).
 */
export default function FlagBody({ idBase, page, itemId, itemVersionId, send, buildId, reason, setReason, comment, setComment, onDone, onAnnounce }: Props) {
  const commentId = `${idBase}-comment`, countId = `${idBase}-count`, warningId = `${idBase}-patient-warning`;
  const [problems, setProblems] = useState<FlagProblem[]>([]);
  const [pending, setPending] = useState(false);
  const [thanks, setThanks] = useState(false);
  /** The refusal or failure line shown inside the dialog (and announced), kept until the next send. */
  const [announcement, setAnnouncement] = useState('');
  const [preview, setPreview] = useState<{ url: string | null; context: FlagContext; rows: Array<{ label: string; value: string }> } | null>(null);
  const commentBox = useRef<HTMLTextAreaElement>(null);
  const busy = useRef(false), mounted = useRef(false), closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const buildFor = buildId ?? import.meta.env.PUBLIC_BUILD_ID as string | undefined;

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; if (closeTimer.current) clearTimeout(closeTimer.current); }; }, []);

  /** Reads what a report would carry right now. Local only: nothing is stored or sent until the student sends. */
  const read = useCallback(async () => {
    // Loaded only now, so the footer's flag costs nothing until a student opens it.
    const [{ buildFlagContext, describeFlagContext, readFlagEnvironment }, { flagPageUrl }] = await Promise.all([import('./flagcontext'), import('./flagpageurl')]);
    const context = buildFlagContext(readFlagEnvironment(window, true, buildFor));
    return { url: flagPageUrl(window.location.href), context, rows: describeFlagContext(context) };
  }, [buildFor]);

  useEffect(() => {
    commentBox.current?.focus();
    void read().then(value => { if (mounted.current) setPreview(value); });
  }, [read]);

  const error = (field: FlagProblem['field']) => problems.find(problem => problem.field === field);
  const errorId = (field: FlagProblem['field']) => `${idBase}-${field}-error`;
  const problemText = (field: FlagProblem['field']) => error(field) && <p id={errorId(field)} className="mt-2 text-sm text-ink">{sentence(error(field)!.message)}</p>;

  const ready = reason !== undefined && (reason !== 'other' || comment.trim() !== '') && !pending && !thanks;

  const submit = async () => {
    if (busy.current) return;
    const now = await read();
    // An address that is not this report's own page (it never is on a real page) is left out rather than refused.
    const { pageUrlMatchesPage } = await import('./flagpageurl');
    const checked = checkReport({
      page, itemId, itemVersionId, reason, comment,
      ...(now.url && pageUrlMatchesPage(now.url, page) ? { pageUrl: now.url } : {}), context: now.context,
    });
    if (!checked.ok) { setProblems(checked.problems); return; }
    setProblems([]); setAnnouncement(''); busy.current = true; setPending(true);
    let result: SendResult;
    try { result = await send(checked.report); } catch { result = 'failed'; }
    if (!mounted.current) return;
    busy.current = false; setPending(false);
    if (result === 'sent' || result === 'sent-basic') {
      setReason(undefined); setComment('');
      setProblems([]);
      setThanks(true);
      // The details are only claimed as saved when they were: a report that went through plain submit_flag has none.
      setAnnouncement(result === 'sent' ? 'Thanks, we got it.' : "Thanks, we got it. Details weren't saved.");
      closeTimer.current = setTimeout(() => { closeTimer.current = null; onDone(); }, THANKS_MS);
    } else if (typeof result === 'object') setAnnouncement(sentence(result.message));
    else setAnnouncement(result === 'too-many' ? "You've sent a few reports this hour. Please try again later." : "It didn't send. Please try again.");
  };

  useEffect(() => { onAnnounce(announcement); }, [announcement, onAnnounce]);

  const summary = preview?.rows ?? [];
  const failed = announcement !== '' && !thanks;

  return <form noValidate className="flex min-h-0 flex-1 flex-col"
    onSubmit={event => { event.preventDefault(); if (ready) void submit(); }}>
    <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-3">
      <label htmlFor={commentId} className="block">Your comment ({reason === 'other' ? 'required' : 'optional'})</label>
      <p id={warningId} className="mt-1 text-sm text-ink" data-testid="flag-patient-warning">{sentence(PATIENT_INFO_WARNING)}</p>
      <textarea ref={commentBox} id={commentId} value={comment} onChange={event => setComment(event.target.value)} required={reason === 'other'}
        readOnly={pending} maxLength={1_000} rows={4}
        aria-invalid={error('comment') ? true : undefined} aria-describedby={[warningId, countId, error('comment') ? errorId('comment') : ''].filter(Boolean).join(' ')}
        className="mt-2 block min-h-11 w-full max-w-full rounded-md border border-control bg-page p-3 text-ink" />
      <p id={countId} className="mt-2 text-sm text-ink-soft">{charactersLeft(comment).toLocaleString('en-US')} characters left</p>
      {problemText('comment')}
      <fieldset disabled={pending || thanks} className="mt-4" aria-describedby={error('reason') ? errorId('reason') : undefined}>
        <legend className="font-medium">What's wrong?</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {REASONS.map(value => <label key={value} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-pill border border-control px-3 py-2">
            <input type="radio" name={`${idBase}-reason`} value={value} checked={reason === value}
              onChange={() => setReason(value)} aria-invalid={error('reason') ? true : undefined} className="size-5 shrink-0 accent-ink" />
            <span>{sentence(reasonInWords(value))}</span>
          </label>)}
        </div>
        {problemText('reason')}
      </fieldset>
      <details className="mt-4 text-sm" onToggle={event => { if ((event.currentTarget as HTMLDetailsElement).open) void read().then(setPreview); }}>
        <summary className="list-item min-h-11 cursor-pointer list-inside py-2.5 font-medium">What we send</summary>
        <div data-testid="flag-what-we-send" className="wrap-anywhere pb-2">
          <dl className="mt-1 grid grid-cols-(--flag-dl-columns) gap-x-3 gap-y-1">
            <dt className="font-medium">Page address</dt><dd data-testid="flag-page-url" className="break-all">{preview?.url ?? 'Not available'}</dd>
            {itemId !== undefined && <><dt className="font-medium">Item</dt><dd className="break-all">{itemId}</dd></>}
            {itemVersionId !== undefined && <><dt className="font-medium">Item version</dt><dd className="break-all">{itemVersionId}</dd></>}
            {summary.map(row => <Fragment key={row.label}><dt className="font-medium">{row.label}</dt><dd>{row.value}</dd></Fragment>)}
          </dl>
          <p className="mt-2 text-ink-soft">Nothing else: no location, page text or email.</p>
        </div>
      </details>
      {problemText('pageUrl')}{problemText('context')}{problemText('page')}{problemText('itemId')}{problemText('itemVersionId')}
    </div>
    <div className="flex shrink-0 items-center gap-3 border-t border-line px-4 py-2">
      {failed
        ? <p role="alert" data-testid="flag-visible-result" className="min-w-0 flex-1 text-sm text-ink">{announcement}</p>
        : <p role="status" data-testid="flag-visible-result" className="min-w-0 flex-1 text-sm text-ink">{announcement}</p>}
      <button type="submit" aria-label="Send" disabled={!ready}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-pill bg-button text-on-button hover:bg-button-hover disabled:opacity-50">
        <svg viewBox="0 0 24 24" className="size-6" aria-hidden="true" focusable="false">
          <path d="M21 3L10 14M21 3l-7 18-4-7-7-4 18-7z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </div>
  </form>;
}
