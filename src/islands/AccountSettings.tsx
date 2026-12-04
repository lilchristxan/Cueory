import { useEffect, useId, useRef, useState } from 'react';
import {
  accountMessage, adaptersFor, deleteGate, offerIfOpen, offerSpreadsheets,
  otherAccountNow, sameIdentity, saveDisplayName, signOutHere, watchExport, type AccountAdapters, type AccountClient,
  type DownloadFile, type ExportWatch,
} from './accountsettings-core';
import { AccountsUnavailable, authButton, authInput } from './SignIn.tsx';
import { getSupabase } from './supabaseclient';
import { reauthHref } from './deletereauth';
import { localDay } from '../scripts/localday';
import { browserStorage, type KeyValueStorage } from '../scripts/storage';

const primary = `${authButton} bg-button text-on-button hover:bg-button-hover`;

function tabStorage(): KeyValueStorage | undefined {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

const dom = () => ({ urls: URL, document, later: (run: () => void, ms: number) => window.setTimeout(run, ms) });

type Phase =
  | { kind: 'loading' | 'failed' | 'off' | 'signed-out' }
  | { kind: 'ready'; adapters: AccountAdapters; userId: string; email: string; name: string }
  | { kind: 'deleted'; message: string; next: string };

interface Props {
  /** Tests pass adapters. Omitted, the page uses the shared client; null keeps accounts off. */
  adapters?: AccountAdapters | null;
}

/** /account (Task 59): display name, download my data, delete my account, then sign out. */
export default function AccountSettings({ adapters }: Props) {
  const [notice, setNotice] = useState('');
  return <>
    <AccountView supplied={adapters} onNotice={setNotice} />
    {notice && <p role="alert" className="mt-6">{notice}</p>}
  </>;
}

function AccountView({ supplied, onNotice }: { supplied: AccountAdapters | null | undefined; onNotice: (message: string) => void }) {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const deletedRef = useRef<HTMLParagraphElement>(null);
  const shownUser = useRef<string | null>(null);
  const deleting = useRef(false);
  const reload = (message = '') => { onNotice(message); setAttempt(value => value + 1); };
  shownUser.current = phase.kind === 'ready' ? phase.userId : null;

  // Another tab can sign out or into a different account while this page is open: start over for whoever is signed in now.
  useEffect(() => {
    let stop = () => {};
    let active = true;
    void (async () => {
      let adapters = supplied;
      if (adapters === undefined) {
        const client = await getSupabase();
        adapters = client ? adaptersFor(client as unknown as AccountClient) : null;
      }
      if (!active || !adapters?.onIdentityChange) return;
      stop = adapters.onIdentityChange(userId => {
        if (deleting.current || shownUser.current === null || userId === shownUser.current) return;
        setPhase({ kind: 'loading' });
        reload(accountMessage('identity-changed'));
      });
    })().catch(() => {});
    return () => { active = false; stop(); };
  }, [supplied]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      let adapters = supplied;
      if (adapters === undefined) {
        const client = await getSupabase();
        adapters = client ? adaptersFor(client as unknown as AccountClient) : null;
      }
      if (!active) return;
      if (!adapters) return setPhase({ kind: 'off' });
      const session = await adapters.session();
      if (!active) return;
      if (!session.signedIn) return setPhase({ kind: 'signed-out' });
      const name = await adapters.readName(session.userId).catch(() => null);
      if (active) setPhase({ kind: 'ready', adapters, userId: session.userId, email: session.email, name: name ?? '' });
    };
    setPhase({ kind: 'loading' });
    load().catch(() => { if (active) setPhase({ kind: 'failed' }); });
    return () => { active = false; };
  }, [supplied, attempt]);

  useEffect(() => { if (phase.kind === 'deleted') deletedRef.current?.focus(); }, [phase.kind]);

  if (phase.kind === 'loading') return <p role="status">opening your account…</p>;
  if (phase.kind === 'failed') return <div>
    <p role="alert">{accountMessage('load-failed')}</p>
    <button type="button" className={`${primary} mt-4`} onClick={() => reload()}>try again</button>
  </div>;
  // Left-aligned like the page heading above it; the sign-in card keeps its centred layout.
  if (phase.kind === 'off') return <AccountsUnavailable align="start" />;
  if (phase.kind === 'signed-out') return <p data-testid="account-signed-out">
    you're signed out. <a href="/signin?next=%2Faccount" className="inline-flex min-h-12 items-center underline">sign in</a>
  </p>;
  if (phase.kind === 'deleted') return <div>
    <p ref={deletedRef} tabIndex={-1} role="status">{phase.message}</p>
    <a href={phase.next} className="mt-4 inline-flex min-h-12 items-center underline">go to the home page</a>
  </div>;
  if (phase.kind !== 'ready') return null;

  return <div className="space-y-10">
    <NameSection adapters={phase.adapters} initial={phase.name} />
    <DataSection adapters={phase.adapters} userId={phase.userId} email={phase.email} onStale={reload} />
    <DeleteSection adapters={phase.adapters} userId={phase.userId} email={phase.email} busy={deleting} onStale={reload}
      onDeleted={(message, next) => setPhase({ kind: 'deleted', message, next })} />
    <SignOutSection adapters={phase.adapters} />
  </div>;
}

function NameSection({ adapters, initial }: { adapters: AccountAdapters; initial: string }) {
  const id = useId();
  const [name, setName] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [outcome, setOutcome] = useState<{ invalid: boolean; message: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setOutcome(null);
    const result = await saveDisplayName(adapters.writeName, name);
    setSaving(false);
    setOutcome({ invalid: result.kind === 'invalid', message: result.message });
    if (result.kind === 'saved') setName(result.name);
    if (result.kind === 'invalid') input.current?.focus();
  };

  return <section aria-labelledby={`${id}-heading`}>
    <h2 id={`${id}-heading`} className="text-xl">display name</h2>
    <form noValidate className="mt-3" onSubmit={event => { event.preventDefault(); void save(); }}>
      <input ref={input} id={`${id}-name`} name="display_name" autoComplete="nickname" maxLength={100}
        aria-labelledby={`${id}-heading`} value={name} readOnly={saving}
        onChange={event => { setName(event.target.value); setOutcome(null); }}
        aria-invalid={outcome?.invalid ? true : undefined}
        aria-describedby={outcome ? `${id}-said` : undefined} className={authInput} />
      <button type="submit" aria-disabled={saving} className={`${primary} mt-4 sm:w-auto sm:px-8`}>
        {saving ? 'saving…' : 'save'}
      </button>
    </form>
    <p id={`${id}-said`} role="status" aria-atomic="true" className="mt-3 text-sm">{outcome?.message}</p>
  </section>;
}

function DataSection({ adapters, userId, email, onStale }: {
  adapters: AccountAdapters; userId: string; email: string; onStale: (message?: string) => void;
}) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [csv, setCsv] = useState<DownloadFile[] | null>(null);
  const [message, setMessage] = useState('');
  // #757: one watch for as long as this section is open. Another account signing in (even A→B→A) or the section
  // closing cancels any download in progress and every file not yet offered, for good.
  const watch = useRef<ExportWatch | null>(null);
  useEffect(() => {
    const current = watchExport(adapters, userId, () => setCsv(null));
    watch.current = current;
    return () => current.close();
  }, [adapters, userId]);

  /**
   * Ends the download without a file. A sign-in event has already closed this section or made the page reload for
   * whoever is signed in now; a change found only by reading the session reloads it here.
   */
  const stopped = (current: ExportWatch | null) => {
    setBusy(false);
    setCsv(null);
    if (current?.state() === 'open') onStale(accountMessage('identity-changed'));
  };

  const download = async () => {
    const current = watch.current;
    if (busy || !current) return;
    if (current.state() !== 'open') return stopped(current);
    setBusy(true);
    setMessage('');
    setCsv(null);
    const today = localDay(new Date());
    let signInDetails: unknown;
    if (!(await sameIdentity(adapters, userId)) || current.state() !== 'open') return stopped(current);
    try {
      signInDetails = await adapters.signInDetails?.();
    } catch {
      // All or nothing, like the database sections: no file without the sign-in details.
      if (current.state() !== 'open') return stopped(current);
      setBusy(false);
      return setMessage(accountMessage('export-failed'));
    }
    let files: Awaited<ReturnType<(typeof import('./accountsettings'))['prepareDownloadFor']>>;
    try {
      const { prepareDownloadFor } = await import('./accountsettings');
      files = await prepareDownloadFor(adapters, userId, { email, signInDetails, storage: browserStorage(), today }, current.signal);
    } catch {
      if (current.state() !== 'open') return stopped(current);
      setBusy(false);
      return setMessage(accountMessage('export-failed'));
    }
    if (current.state() !== 'open' || (!files.ok && 'changed' in files)) return stopped(current);
    setBusy(false);
    if (!files.ok) return setMessage(files.message);
    if (!offerIfOpen(files.json, current, dom())) return stopped(current);
    setCsv(files.csv);
    setMessage(accountMessage('export-downloading'));
  };

  const spreadsheets = async () => {
    const current = watch.current;
    if (!csv || !current) return;
    if (current.state() !== 'open' || !(await sameIdentity(adapters, userId)) || current.state() !== 'open') return stopped(current);
    offerSpreadsheets(csv, current, dom());
    setMessage(accountMessage('export-csv-downloading'));
  };

  return <section aria-labelledby={`${id}-heading`}>
    <h2 id={`${id}-heading`} className="text-xl">your data</h2>
    <div className="mt-3 flex flex-col gap-3 sm:flex-row">
      <button type="button" aria-disabled={busy} className={`${primary} sm:w-auto sm:px-8`} onClick={() => { void download(); }}>
        {busy ? 'getting your data…' : 'download my data'}
      </button>
      {csv && <button type="button" className={`${authButton} sm:w-auto sm:px-8`} onClick={() => { void spreadsheets(); }}>
        download spreadsheet files
      </button>}
    </div>
    <p role="status" aria-atomic="true" className="mt-3 text-sm">{message}</p>
  </section>;
}

type Summary = { kind: 'idle' | 'loading' } | { kind: 'lines'; lines: string[] } | { kind: 'failed'; message: string };

function DeleteSection({ adapters, userId, email, busy, onStale, onDeleted }: {
  adapters: AccountAdapters; userId: string; email: string; busy: { current: boolean }; onStale: (message?: string) => void; onDeleted: (message: string, next: string) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState<Summary>({ kind: 'idle' });
  const [typed, setTyped] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [message, setMessage] = useState('');
  const toggle = useRef<HTMLButtonElement>(null);
  const confirm = useRef<HTMLInputElement>(null);
  const gate = deleteGate(typed);
  const locked = !gate.ready || deleting;

  const show = async () => {
    setOpen(true);
    setSummary({ kind: 'loading' });
    requestAnimationFrame(() => confirm.current?.focus());
    try {
      const { deletionLines } = await import('./accountsettings');
      const result = await deletionLines(adapters.reader, { email, storage: browserStorage(), today: localDay(new Date()) });
      setSummary(result.ok ? { kind: 'lines', lines: result.lines } : { kind: 'failed', message: result.message });
    } catch {
      setSummary({ kind: 'failed', message: accountMessage('summary-failed') });
    }
  };

  const close = () => {
    if (deleting) return;
    setOpen(false);
    setTyped('');
    setMessage('');
    requestAnimationFrame(() => toggle.current?.focus());
  };

  const remove = async () => {
    if (locked) return;
    setDeleting(true);
    busy.current = true;
    setMessage('');
    // A -> B -> A is still a changed sign-in. Keep a permanent abort signal from the instant of confirmation.
    const controller = new AbortController();
    const stop = adapters.onIdentityChange?.(nextId => { if (nextId !== userId) controller.abort(); });
    let result: Awaited<ReturnType<(typeof import('./accountsettings'))['deleteMyAccount']>>;
    try {
      const { deleteMyAccount } = await import('./accountsettings');
      result = await deleteMyAccount({
        userId, typed, signal: controller.signal, stillSame: () => sameIdentity(adapters, userId),
        otherAccountNow: () => otherAccountNow(adapters, userId), deleteAccount: adapters.deleteAccount,
        signOut: adapters.signOut, local: browserStorage(), session: tabStorage(),
      });
    } catch {
      result = { kind: 'failed', message: accountMessage('delete-failed') };
    } finally {
      stop?.();
      busy.current = false;
      setDeleting(false);
    }
    if (result.kind === 'deleted') onDeleted(result.message, result.next);
    else {
      // A network abort cannot prove whether deletion reached the server. Show that warning,
      // then reload for the current account instead of leaving A's stale settings on screen for B.
      if (result.kind === 'identity-changed' || controller.signal.aborted) return onStale(result.message);
      setMessage(result.message);
    }
  };

  return <section aria-labelledby={`${id}-heading`}>
    <h2 id={`${id}-heading`} className="text-xl">delete account</h2>
    {!adapters.deleteAccount ? <p className="mt-3">{accountMessage('delete-unavailable')}</p> : <>
      <button ref={toggle} type="button" aria-expanded={open} aria-controls={`${id}-panel`}
        className={`${authButton} mt-3 sm:w-auto sm:px-8`} onClick={() => { if (open) close(); else void show(); }}>
        delete my account
      </button>
      <div id={`${id}-panel`} hidden={!open} className="mt-4 rounded-lg border border-line p-5">
        <p>this can't be undone. it removes:</p>
        {summary.kind === 'loading' && <p role="status" className="mt-2 text-ink-soft">checking what's saved…</p>}
        {summary.kind === 'lines' && <ul className="mt-2 list-disc pl-6">
          {summary.lines.map(line => <li key={line}>{line}</li>)}
        </ul>}
        {summary.kind === 'failed' && <p className="mt-2">{summary.message}</p>}
        <form noValidate className="mt-4" onSubmit={event => { event.preventDefault(); void remove(); }}>
          <label htmlFor={`${id}-confirm`}>type delete to confirm</label>
          <input ref={confirm} id={`${id}-confirm`} name="confirm" autoComplete="off" autoCapitalize="none" spellCheck={false}
            maxLength={20} value={typed} readOnly={deleting} onChange={event => { setTyped(event.target.value); setMessage(''); }}
            aria-describedby={gate.hint ? `${id}-hint` : undefined} className={authInput} />
          {gate.hint && <p id={`${id}-hint`} className="mt-2 text-sm">{gate.hint}</p>}
          <div className="mt-4 flex flex-col gap-3 sm:flex-row">
            <button type="submit" aria-disabled={locked} className={`${primary} sm:w-auto sm:px-8`}>
              {deleting ? 'deleting…' : 'delete my account forever'}
            </button>
            <button type="button" className={`${authButton} sm:w-auto sm:px-8`} onClick={close}>keep my account</button>
          </div>
        </form>
        <p role="status" aria-atomic="true" className="mt-3 text-sm">{message}</p>
        {message.includes("sign in again to delete your account") &&
          <a href={reauthHref()} className="mt-2 inline-flex min-h-12 items-center underline">sign in again</a>}
      </div>
    </>}
  </section>;
}

function SignOutSection({ adapters }: { adapters: AccountAdapters }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const leave = async () => {
    if (busy) return;
    setBusy(true);
    setMessage('');
    const result = await signOutHere(adapters.signOut);
    if (result.ok) return window.location.assign(result.next);
    setBusy(false);
    setMessage(result.message);
  };

  return <div className="border-t border-line pt-8">
    <button type="button" aria-disabled={busy} className={`${authButton} sm:w-auto sm:px-8`} onClick={() => { void leave(); }}>
      {busy ? 'signing out…' : 'sign out'}
    </button>
    <p role="status" aria-atomic="true" className="mt-3 text-sm">{message}</p>
  </div>;
}
