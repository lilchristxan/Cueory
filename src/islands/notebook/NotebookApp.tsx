import type { JSONContent } from '@tiptap/core';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { watchMedia } from './floating';
import { focusIfLost, useLostDialogKeys } from './focus';
import FullscreenButton from '../FullscreenButton';
import { Icon } from './icons';
import type { createAutosave } from './autosave';
import type { backupForDownload } from './backup';
import { exportPageMarkdown, exportPagesJson, safeFilename } from './io';
import type { ClipPicker } from './ClipPicker';
import type { Destination } from './clipdestination';
import type { Clip, insertClip } from './clips';
import { Menu, type MenuItem } from './Menu';
import type { AccountNotebookStore } from './notebookstore';
import {
  addPage, courses, courseName, duplicatePage, findPage, hasContent, movePage, newId, nextAfterTrash, renamePage, setDoc, trail, trashPage, trashed, untitled,
  type NotebookPage,
} from './pages';
import { SaveStatus } from './SaveStatus';
import { Sidebar } from './Sidebar';
import type { LoadState } from './loadretry';
import { injectedStore } from './teststore';
import { useAutosave } from './useAutosave';
import {
  actionLabel, confirmTitle, deleteMany, pruneSelection, restoreMany, selectState, targetIds, toggleAll, toggleOne, withChildren, type SelectState,
} from './trashselect';
import { useAnnounce } from '../studyset/useAnnounce';
import { LOAD_FAILED, useStudySetDialog } from '../studyset/useStudySetDialog';
import { getSupabase } from '../supabaseclient';

interface Props {
  /** Where the Sign in button goes. */
  signInHref: string;
  /** Staging, previews and test builds only: ?preview=1 opens the editor without an account, for checking it. */
  previewAllowed: boolean;
  /** The docked side panel on study pages: no logo, no account link, the page list slides over the writing. */
  compact?: boolean;
  /** A clip waiting to be saved (from the right-click menu or the selection button). */
  clip?: { clip: Clip; path: string } | null;
  /** What saves a clip. Only the side panel does, so it brings this along and the notebook page does not load it. */
  clipTools?: { ClipPicker: typeof ClipPicker; insertClip: typeof insertClip };
  /** Called once the clip is saved or the picker is cancelled. */
  onClipDone?: () => void;
}

type Access = 'checking' | 'signedOut' | 'signedIn' | 'preview';

/**
 * The cueory logo at the top middle: the same brand v1.0 artwork files and the same .logo classes as Wordmark.astro (global.css
 * shows the Espresso file by day and the Ivory file in the evening). Never retyped or restyled. Every screen size shows the emblem.
 */
// The editor engine (TipTap and ProseMirror) downloads only once a signed-in student has a page open.
// The "Couldn't save your notes" pop-up downloads as soon as autosave starts (while the connection works), not with the page.
const loadSaveFailedDialog = () => import('./SaveFailedDialog');
const SaveFailedDialog = lazy(() => loadSaveFailedDialog().then((module) => ({ default: module.SaveFailedDialog })));
const AccountNotices = lazy(() => import('./AccountNotices'));
const NotebookEditor = lazy(() => import('./NotebookEditor').then((module) => ({ default: module.NotebookEditor })));

function Logo() {
  const name = 'emblem';
  const widths = [96, 192, 384];
  const set = (mode: 'light' | 'dark') => widths.map((w) => `/brand/v1/${name}-${mode}-${w}.png ${w}w`).join(', ');
  const size = { width: 384, height: 428 };
  return (
    <a className="nb-logo" href="/" aria-label="cueory home" data-variant="emblem">
      <span className="logo">
        {(['light', 'dark'] as const).map((mode) => (
          <img
            key={mode}
            className={mode === 'light' ? 'logo-day' : 'logo-evening'}
            src={`/brand/v1/${name}-${mode}-${widths[1]}.png`}
            srcSet={set(mode)}
            sizes="2.25rem"
            width={size.width}
            height={size.height}
            alt=""
            aria-hidden="true"
            loading="eager"
            data-image-priority="header"
            decoding="async"
            draggable={false}
          />
        ))}
      </span>
    </a>
  );
}

function firstPage(): NotebookPage {
  return addPage([], { courseId: courses[0]!.id }).page;
}

function downloadText(filename: string, text: string, mime: string): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export default function NotebookApp({ signInHref, previewAllowed, compact = false, clip = null, clipTools, onClipDone }: Props) {
  const [access, setAccess] = useState<Access>('checking');
  const [phone, setPhone] = useState(false);
  const [docked, setDocked] = useState(!compact);
  const [sidebarOpen, setSidebarOpen] = useState(!compact);
  const [pages, setPages] = useState<NotebookPage[]>(() => [firstPage()]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [trashOpen, setTrashOpen] = useState(false);
  const [pageMenu, setPageMenu] = useState(false);
  const [rev, setRev] = useState(0);
  const [ioStatus, setIoStatus] = useState<string | null>(null);
  const [message, setMessage] = useAnnounce();
  const titleRef = useRef<HTMLInputElement | null>(null);
  const pageMenuButton = useRef<HTMLButtonElement>(null);
  const sidebarButton = useRef<HTMLButtonElement>(null);
  const sidebarBox = useRef<HTMLElement>(null);
  const drawerWasOpen = useRef(false);
  const focusTitle = useRef(false);
  const docTimer = useRef<number | undefined>(undefined);
  const pending = useRef<{ id: string; doc: JSONContent } | null>(null);
  // Signed in: whether the account's pages have been read (or the read failed).
  const [stored, setStored] = useState(false);
  // The account notebook (accountnotebook.ts) downloads only for a signed-in student, so the notebook's first load stays small.
  const [account, setAccount] = useState<AccountNotebookStore | null>(null);
  // Autosave (autosave.ts) comes with it.
  const [createSaver, setCreateSaver] = useState<typeof createAutosave | null>(null);
  // Clips saved while that download is still on its way, recorded as soon as it arrives.
  const earlyClips = useRef<Array<{ page: NotebookPage; clip: Clip }>>([]);
  // Pages deleted for good in this tab. The ones deleted before the store arrived are deleted as soon as it does, before
  // the account's pages are read, and none of them is ever put back by that read.
  const deletedForGood = useRef(new Set<string>());
  const [loadState, setLoadState] = useState<LoadState>({ status: 'loading' });
  const earlyDeletes = useRef<string[]>([]);
  // The open editor's key by page, where it is not the page's id: text that goes on under a new id keeps its editor.
  const editorKeys = useRef(new Map<string, string>());
  const seen = useRef(new Map<string, NotebookPage>(pages.map((page) => [page.id, page])));

  // Only a signed-in student's pages are saved (a test build may swap in its own store; see injectedStore). Nothing is saved
  // while the account store's persists is false, and then none of this shows. It turns true once the account's pages are read.
  const testStore = useMemo(() => injectedStore(previewAllowed), [previewAllowed]);
  const savingStore = access === 'signedIn' ? (stored && account?.persists ? account : null) : access === 'preview' ? testStore : null;
  const { autosave, snapshot: saveState } = useAutosave(savingStore, createSaver);
  useEffect(() => {
    if (access === 'preview' && testStore) import('./autosave').then((module) => setCreateSaver(() => module.createAutosave)).catch(() => undefined);
  }, [access, testStore]);
  useEffect(() => {
    if (autosave) loadSaveFailedDialog().catch(() => undefined);
  }, [autosave]);

  useEffect(() => {
    if (compact) return;
    const stops = [
      watchMedia('(max-width: 39.99rem)', setPhone),
      watchMedia('(min-width: 64rem)', (matches) => {
        setDocked(matches);
        setSidebarOpen(matches);
      }),
    ];
    return () => stops.forEach((stop) => stop());
  }, [compact]);

  useEffect(() => {
    let live = true;
    if (previewAllowed && new URLSearchParams(window.location.search).get('preview') === '1') {
      setAccess('preview');
      return;
    }
    getSupabase()
      .then(async (client) => {
        if (!client) return false;
        const { data } = await client.auth.getSession();
        return Boolean(data.session);
      })
      .catch(() => false)
      .then((signedIn) => {
        if (live) setAccess(signedIn ? 'signedIn' : 'signedOut');
      });
    return () => {
      live = false;
    };
  }, [previewAllowed, compact]);

  // Signed in: the pages kept with the account replace the blank page the tab opened with (accountnotebook.ts). Saving
  // starts only once a read has worked, and a download that fails is shown and tried again.
  useEffect(() => {
    if (access !== 'signedIn') return;
    let live = true;
    let stop = () => {};
    const start = () => {
      import('./accountnotebook').then(({ openAccountNotebook }) => {
        if (!live) return;
        stop = openAccountNotebook({
          earlyClips: earlyClips.current,
          earlyDeletes: earlyDeletes.current,
          deleted: deletedForGood.current,
          onStore: (store, create) => {
            setAccount(store);
            setCreateSaver(() => create);
          },
          onState: setLoadState,
          adopt: (saved, change, moved) => {
            // Pages from the account are already saved: autosave only sends them again once they change.
            for (const page of saved) seen.current.set(page.id, page);
            // Text typed in the last moments goes into the pages first, and all of it is drawn at once, so no key press
            // lands between the old list and the new one.
            const shown = shownId.current;
            if (moved) {
              const keys = editorKeys.current;
              keys.set(moved.copyId, keys.get(moved.id) ?? moved.id);
              keys.set(moved.id, newId());
            }
            flushSync(() => {
              flushRef.current();
              setPages(change);
              setCurrentId((id) => (moved && shown === moved.id ? moved.copyId : id ?? shown));
            });
          },
          onReady: () => setStored(true),
        });
      }, () => {
        if (!live) return;
        setLoadState({ status: 'failed', reason: 'offline' });
        const timer = window.setTimeout(start, 3000);
        stop = () => window.clearTimeout(timer);
      });
    };
    start();
    return () => {
      live = false;
      stop();
    };
  }, [access]);

  const current = findPage(pages, currentId) && !findPage(pages, currentId)!.trashed ? findPage(pages, currentId)! : pages.find((page) => !page.trashed) ?? null;
  const shownId = useRef<string | null>(null);
  shownId.current = current?.id ?? null;

  // The editor reports its text a moment after typing stops, and at once when it closes.
  const flush = useCallback(() => {
    window.clearTimeout(docTimer.current);
    const next = pending.current;
    if (!next) return;
    pending.current = null;
    setPages((previous) => setDoc(previous, next.id, next.doc));
  }, []);
  const flushRef = useRef(flush);

  // Every page that changed in any way (text, title, move, Trash, a clip, an import) goes to autosave. A change made before
  // autosave starts (the account's pages still loading) is picked up as soon as it does.
  useEffect(() => {
    if (!autosave) return;
    for (const page of pages) {
      if (seen.current.get(page.id) === page) continue;
      seen.current.set(page.id, page);
      autosave.change(page);
    }
  }, [pages, autosave]);

  const onDoc = useCallback(
    (id: string, doc: JSONContent, now: boolean) => {
      pending.current = { id, doc };
      window.clearTimeout(docTimer.current);
      if (now) flush();
      else docTimer.current = window.setTimeout(flush, 300);
    },
    [flush],
  );

  // Leaving with writing that is not saved asks first: any writing while nothing is kept, or the pages still waiting to save.
  useEffect(() => {
    if (!autosave && account?.persists) return;
    const warn = (event: BeforeUnloadEvent) => {
      const unsaved = Boolean(pending.current) || Boolean(account?.hasPending()) || (autosave ? autosave.hasUnsaved() : pages.some(hasContent));
      if (!unsaved) return;
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pages, autosave, account]);

  // Below 64rem the pages (with Import and Export all) are a drawer over a dimmed page. Focus moves into it when it opens, and
  // back to its button when it closes, unless something else has taken it by then. This runs
  // before the title takes focus below, because an inert title cannot.
  const drawer = !docked && sidebarOpen;
  useEffect(() => {
    if (drawer === drawerWasOpen.current) return;
    drawerWasOpen.current = drawer;
    sidebarBox.current?.nextElementSibling?.toggleAttribute('inert', drawer); // the page being written, dimmed behind the drawer
    if (drawer) {
      sidebarBox.current?.querySelector<HTMLElement>('button')?.focus();
      return;
    }
    const active = document.activeElement;
    if (!active || active === document.body || sidebarBox.current?.contains(active)) sidebarButton.current?.focus();
  }, [drawer]);

  useEffect(() => {
    if (focusTitle.current && titleRef.current) {
      focusTitle.current = false;
      titleRef.current.focus();
      titleRef.current.select();
    }
  });

  /** The pages with the text typed in the last moments included, for actions that read a page's text. */
  const takePages = () => {
    const next = pending.current;
    flush();
    return next ? setDoc(pages, next.id, next.doc) : pages;
  };

  const open = (id: string) => {
    flush();
    setTrashOpen(false);
    setCurrentId(id);
    if (!docked) setSidebarOpen(false);
  };

  const importer = useStudySetDialog('notebook', {
    current: { title: 'Notebook', pages },
    courseId: current?.courseId ?? courses[0]!.id,
    // The Import row goes with the sidebar on a small screen. This button is always there.
    returnFocus: sidebarButton,
    // Added next to the pages that are there, and the first one opens.
    onImport: (added) => {
      // Found before anything is added, so a failure adds nothing.
      const first = added.pages.find((page) => !page.trashed);
      setPages([...takePages(), ...added.pages]);
      if (first) open(first.id);
      setMessage(`${added.pages.length} ${added.pages.length === 1 ? 'page' : 'pages'} added`);
    },
  });

  const create = (input: { courseId: string; parentId?: string | null }) => {
    const made = addPage(takePages(), input);
    setPages(made.pages);
    focusTitle.current = true;
    open(made.page.id);
  };

  const trash = (id: string) => {
    const base = takePages();
    const after = trashPage(base, id);
    if (!after.some((page) => !page.trashed)) {
      const made = addPage(after, { courseId: findPage(base, id)?.courseId ?? courses[0]!.id });
      setPages(made.pages);
      setCurrentId(made.page.id);
      return;
    }
    setPages(after);
    if (current && (current.id === id || current.parentId === id)) setCurrentId(nextAfterTrash(base, id)?.id ?? null);
  };

  const menuItemsFor = (page: NotebookPage): MenuItem[] => [
    {
      id: 'rename',
      label: 'Rename',
      icon: <Icon name="rename" />,
      onSelect: () => {
        focusTitle.current = true;
        open(page.id);
      },
    },
    ...(page.parentId === null
      ? [{ id: 'add-inside', label: 'Add page inside', icon: <Icon name="plus" />, onSelect: () => create({ courseId: page.courseId, parentId: page.id }) }]
      : []),
    {
      id: 'duplicate',
      label: 'Duplicate',
      icon: <Icon name="duplicate" />,
      onSelect: () => {
        const copy = duplicatePage(takePages(), page.id);
        if (copy) {
          setPages(copy.pages);
          open(copy.page.id);
        }
      },
    },
    {
      id: 'move',
      label: 'Move to',
      icon: <Icon name="folder" />,
      children: courses.map((course) => ({
        id: course.id,
        label: course.name,
        current: course.id === page.courseId && page.parentId === null,
        onSelect: () => {
          flush();
          setPages((previous) => movePage(previous, page.id, course.id));
        },
      })),
    },
    {
      id: 'export-md',
      label: 'Export Markdown',
      icon: <Icon name="page" />,
      onSelect: () => {
        flush();
        const latest = findPage(takePages(), page.id) ?? page;
        downloadText(safeFilename(latest.title, 'md'), exportPageMarkdown(latest), 'text/markdown;charset=utf-8');
      },
    },
    {
      id: 'export-json',
      label: 'Export JSON',
      icon: <Icon name="page" />,
      onSelect: () => {
        flush();
        const latest = findPage(takePages(), page.id) ?? page;
        downloadText(safeFilename(latest.title, 'json'), exportPagesJson([latest]), 'application/json;charset=utf-8');
      },
    },
    { id: 'delete', label: 'Delete', icon: <Icon name="trash" />, separatorBefore: true, onSelect: () => trash(page.id) },
  ];

  const saveClip = (destination: Destination) => {
    if (!clip || !clipTools) return;
    const made = clipTools.insertClip(takePages(), destination, clip.clip);
    setPages(made.pages);
    // The page itself is saved by autosave; the clip's record of where it came from follows once the page is saved.
    if (access === 'signedIn') {
      if (account) account.saveClip(made.page, clip.clip).catch(() => undefined);
      else earlyClips.current.push({ page: made.page, clip: clip.clip });
    }
    setTrashOpen(false);
    setCurrentId(made.page.id);
    setRev((value) => value + 1);
    onClipDone?.();
  };

  const crumbs = useMemo(() => (current ? trail(pages, current.id) : []), [pages, current]);
  const accountHref = access === 'signedIn' ? '/account' : signInHref;

  if (access === 'checking') return <div className="nb-app" data-phone={phone ? '' : undefined} aria-busy="true" />;

  if (access === 'signedOut') {
    return (
      <div className="nb-app" data-phone={phone ? '' : undefined}>
        <header className="nb-bar" data-study-bar>
          <a className="nb-icon-button" href="/learn" aria-label="Back to study"><Icon name="left" /></a>
          <nav aria-label="Breadcrumb" className="nb-crumbs"><ol><li aria-current="page"><span className="nb-crumb-now">Notebook</span></li></ol></nav>
          <Logo />
          <FullscreenButton className="nb-icon-button" />
        </header>
        <div className="nb-signed-out">
          <h1 className="sr-only">Notebook</h1>
          <span className="nb-signed-out-icon" aria-hidden="true"><Icon name="notebook" size={40} /></span>
          <a className="nb-button" href={signInHref}>Sign in</a>
        </div>
      </div>
    );
  }

  /** A file that goes in just as it is written is added at once. Anything else opens the dialog, which says what will happen. */
  const handleImport = async (file: File) => {
    setIoStatus(null);
    setMessage('');
    const reader = await importer.load();
    if (!reader) return setIoStatus(LOAD_FAILED);
    const opened = await reader.openFile(file, 'notebook');
    if ('error' in opened) return setIoStatus(opened.error);
    const checked = reader.checkFile(opened.source, 'notebook', current?.courseId ?? courses[0]!.id);
    if ('error' in checked) setIoStatus(checked.error);
    else if ('ready' in checked) {
      const problem = importer.add(checked.ready);
      if (problem) setIoStatus(problem);
    } else importer.open({ source: opened.source });
  };

  const handleExportAll = () => {
    flush();
    importer.open({ tab: 'export' });
  };

  const handleDownloadCopy = (backup: typeof backupForDownload) => {
    const waiting = pending.current?.id;
    const all = takePages();
    const { text, filename } = backup(all, waiting ? [...saveState.unsavedIds, waiting] : saveState.unsavedIds);
    downloadText(filename, text, 'application/json;charset=utf-8');
    autosave?.dismiss();
  };

  const saveStatusNode = autosave ? <SaveStatus status={saveState.status} /> : null;

  const sidebarShown = docked ? sidebarOpen : sidebarOpen;
  const sidebar = (
    <Sidebar
      pages={pages}
      currentId={current?.id ?? null}
      trashOpen={trashOpen}
      onOpen={open}
      onNewPage={() => create({ courseId: current?.courseId ?? courses[0]!.id })}
      onImport={handleImport}
      onExportAll={handleExportAll}
      ioStatus={ioStatus}
      onOpenTrash={() => {
        flush();
        setTrashOpen(true);
        if (!docked) setSidebarOpen(false);
      }}
      rowMenu={menuItemsFor}
    />
  );

  const pageMenuNode =
    pageMenu && current ? (
      <div className="nb-page-menu">
        <Menu
          label="Page menu"
          items={menuItemsFor(current)}
          ignore={pageMenuButton}
          onClose={(reason) => {
            setPageMenu(false);
            if (reason === 'escape' || reason === 'select') pageMenuButton.current?.focus();
          }}
        />
      </div>
    ) : null;

  const pageMenuButtonNode = !trashOpen && current ? (
    <button ref={pageMenuButton} type="button" className="nb-icon-button" aria-label="Page menu" aria-haspopup="menu" aria-expanded={pageMenu} onClick={() => setPageMenu(!pageMenu)}>
      <Icon name="dots" />
    </button>
  ) : null;

  const header = phone ? (
    <header className="nb-bar" data-study-bar inert={drawer}>
      <a className="nb-icon-button" href="/learn" aria-label="Back to study"><Icon name="left" /></a>
      <Logo />
      <span className="nb-spacer" />
      <FullscreenButton className="nb-icon-button" />
      {saveStatusNode}
      {pageMenuButtonNode}
      <button ref={sidebarButton} type="button" className="nb-icon-button" aria-label="Pages and search" aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(!sidebarOpen)}>
        <Icon name="search" />
      </button>
      {pageMenuNode}
    </header>
  ) : (
    <header className="nb-bar" data-study-bar={compact ? undefined : ''} inert={drawer}>
      <button ref={sidebarButton} type="button" className="nb-icon-button" aria-label={sidebarShown ? 'Collapse sidebar' : 'Expand sidebar'} aria-expanded={sidebarShown} onClick={() => setSidebarOpen(!sidebarOpen)}>
        <Icon name="sidebar" />
      </button>
      <nav aria-label="Breadcrumb" className="nb-crumbs">
        <ol>
          {(trashOpen ? [{ label: 'Trash', pageId: null }] : crumbs).map((crumb, index, all) => (
            <li key={`${crumb.label}-${index}`} aria-current={index === all.length - 1 ? 'page' : undefined}>
              {index > 0 ? <Icon name="right" size={14} /> : null}
              {index === all.length - 1 ? (
                <span className="nb-crumb-now">{crumb.label}</span>
              ) : crumb.pageId ? (
                <button type="button" className="nb-crumb-link" onClick={() => open(crumb.pageId!)}>{crumb.label}</button>
              ) : (
                <span>{crumb.label}</span>
              )}
            </li>
          ))}
        </ol>
      </nav>
      {compact ? null : <Logo />}
      <span className="nb-spacer" />
      <FullscreenButton className="nb-icon-button" />
      {saveStatusNode}
      {pageMenuButtonNode}
      {compact ? null : <a className="nb-icon-button nb-account" href={accountHref} aria-label="Account"><Icon name="account" /></a>}
      {pageMenuNode}
    </header>
  );

  return (
    <div className="nb-app" data-phone={phone ? '' : undefined} data-docked={docked ? '' : undefined} data-sidebar={sidebarShown ? 'open' : 'closed'}>
      {header}
      <p className="sr-only" role="status">{message}</p>
      {clip && clipTools ? (
        <clipTools.ClipPicker
          clip={clip.clip}
          path={clip.path}
          pages={pages.filter((page) => !page.trashed)}
          currentId={current?.id ?? null}
          signedIn={access === 'signedIn'}
          signInHref={signInHref}
          onSave={saveClip}
          onCancel={() => onClipDone?.()}
        />
      ) : null}
      <div className="nb-body">
        {!docked && sidebarShown ? <div className="nb-scrim" aria-hidden="true" onClick={(event) => { if (event.target === event.currentTarget) setSidebarOpen(false); }} /> : null}
        <aside
          ref={sidebarBox}
          className="nb-sidebar"
          tabIndex={docked ? undefined : -1}
          hidden={!sidebarShown}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !docked) {
              setSidebarOpen(false);
              return;
            }
            if (event.key !== 'Tab' || docked) return;
            // The page behind the drawer is dimmed and inert, so Tab goes round inside the drawer.
            const stops = [...event.currentTarget.querySelectorAll<HTMLElement>('button, input:not([tabindex="-1"])')];
            const last = event.shiftKey ? stops[0] : stops.at(-1);
            if (document.activeElement !== last && !(event.shiftKey && document.activeElement === event.currentTarget)) return;
            event.preventDefault();
            (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
          }}
        >
          {sidebar}
        </aside>
        <div className="nb-content">
          {access === 'signedIn' && loadState.status === 'failed' ? (
            <p role="status" className="nb-error" data-load-failed={loadState.reason}>
              {loadState.reason === 'offline'
                ? "You're offline, so your saved notes can't open yet. Changes here aren't saved until they do."
                : "Your saved notes couldn't open. Cueory will keep trying; changes here aren't saved until then."}
            </p>
          ) : null}
          {account ? <Suspense fallback={null}><AccountNotices store={account} /></Suspense> : null}
          {trashOpen ? (
            <TrashList
              pages={trashed(pages)}
              onRestore={(ids) => setPages((previous) => restoreMany(previous, ids))}
              onDelete={(ids) => setPages((previous) => {
                const next = deleteMany(previous, ids);
                if (access === 'signedIn') {
                  // Pages deleted for good are deleted from the account too, so they don't come back on another device.
                  const kept = new Set(next.map((page) => page.id));
                  const gone = previous.filter((page) => !kept.has(page.id)).map((page) => page.id);
                  for (const id of gone) {
                    seen.current.delete(id);
                    deletedForGood.current.add(id);
                  }
                  if (gone.length && account) account.deletePages(gone).catch(() => undefined);
                  else if (gone.length) earlyDeletes.current.push(...gone);
                }
                return next;
              })}
            />
          ) : current ? (
            <Suspense fallback={null}>
              <NotebookEditor
                key={`${editorKeys.current.get(current.id) ?? current.id}-${rev}`}
                page={current}
                phone={phone}
                titleRef={titleRef}
                onTitle={(title) => setPages((previous) => renamePage(previous, current.id, title))}
                onDoc={onDoc}
              />
            </Suspense>
          ) : null}
        </div>
      </div>
      {importer.node}
      {saveState.notice ? (
        <Suspense fallback={null}>
          <SaveFailedDialog reason={saveState.notice} onDownload={handleDownloadCopy} onKeepEditing={() => autosave?.dismiss()} />
        </Suspense>
      ) : null}
    </div>
  );
}

/** The Trash screen's own page heading (one heading per screen: the signed-out screen and the editor have theirs). */
const TrashTitle = 'h1';

function Circle({ state }: { state: SelectState }) {
  return (
    <span className="nb-circle" data-state={state} aria-hidden="true">
      {state === 'all' ? <Icon name="check" size={14} /> : state === 'some' ? <span className="nb-circle-dash" /> : null}
    </span>
  );
}

function SelectAllBox({ state, onChange }: { state: SelectState; onChange: () => void }) {
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (box.current) box.current.indeterminate = state === 'some';
  }, [state]);
  return (
    <>
      <input ref={box} type="checkbox" className="nb-check-input" aria-label="Select all" checked={state === 'all'} onChange={onChange} />
      <Circle state={state} />
    </>
  );
}

function TrashList({ pages, onRestore, onDelete }: { pages: NotebookPage[]; onRestore: (ids: string[]) => void; onDelete: (ids: string[]) => void }) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [confirming, setConfirming] = useState(false);
  const own = useMemo(() => pruneSelection(selected, pages), [selected, pages]);
  const live = useMemo(() => withChildren(own, pages), [own, pages]);
  const state = selectState(live, pages);
  const empty = pages.length === 0;
  const targets = targetIds(live, pages);
  const dialog = useRef<HTMLDivElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (confirming) dialog.current?.querySelector<HTMLElement>('button')?.focus();
  }, [confirming]);
  const close = () => {
    setConfirming(false);
    deleteButton.current?.focus();
  };
  useLostDialogKeys(confirming, dialog, close);
  /** Restore and Delete turn off when the Trash is empty, so focus goes to the heading then. */
  const keepPlace = () => focusIfLost(() => (deleteButton.current?.disabled ? heading.current : deleteButton.current));
  return (
    <div className="nb-column">
      <TrashTitle ref={heading} tabIndex={-1} className="nb-trash-title">Trash</TrashTitle>
      {empty ? <p className="nb-trash-empty">Trash is empty</p> : null}
      <div className="nb-trash-actions">
        <button type="button" className="nb-button nb-button-quiet" disabled={empty} onClick={() => { onRestore(targets); setSelected(new Set()); keepPlace(); }}>
          {actionLabel('Restore', live, pages)}
        </button>
        <button ref={deleteButton} type="button" className="nb-button nb-button-quiet" disabled={empty} onClick={() => setConfirming(true)}>
          {actionLabel('Delete', live, pages)}
        </button>
      </div>
      {empty ? null : (
        <label className="nb-trash-row nb-trash-head">
          <span className="nb-trash-name nb-trash-label">Select all</span>
          <SelectAllBox state={state} onChange={() => setSelected(toggleAll(live, pages))} />
        </label>
      )}
      <ul className="nb-trash-list">
        {pages.map((page) => {
          const title = page.title || untitled;
          const covered = !own.has(page.id) && live.has(page.id);
          return (
            <li key={page.id}>
              <label className="nb-trash-row">
                <span className="nb-trash-name nb-trash-label">
                  {title}
                  <span className="sr-only">, {courseName(page.courseId)}</span>
                </span>
                <input type="checkbox" className="nb-check-input" aria-label={`Select ${title}`} checked={live.has(page.id)} disabled={covered} onChange={() => setSelected(toggleOne(own, page.id))} />
                <Circle state={live.has(page.id) ? 'all' : 'none'} />
              </label>
            </li>
          );
        })}
      </ul>
      {confirming ? (
        <>
          <div className="nb-scrim" aria-hidden="true" onClick={(event) => { if (event.target === event.currentTarget) close(); }} />
          <div
            ref={dialog}
            role="dialog"
            aria-modal="true"
            aria-label={confirmTitle(targets.length)}
            className="nb-dialog"
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.stopPropagation();
                close();
              }
              if (event.key === 'Tab') {
                const buttons = Array.from(dialog.current?.querySelectorAll<HTMLElement>('button') ?? []);
                const first = buttons[0];
                const last = buttons.at(-1);
                if (event.shiftKey && document.activeElement === first) {
                  event.preventDefault();
                  last?.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                  event.preventDefault();
                  first?.focus();
                }
              }
            }}
          >
            <p className="nb-dialog-title">{confirmTitle(targets.length)}</p>
            <div className="nb-dialog-actions">
              <button type="button" className="nb-button nb-button-quiet" onClick={close}>Cancel</button>
              <button type="button" className="nb-button" onClick={() => { onDelete(targets); setSelected(new Set()); setConfirming(false); keepPlace(); }}>Delete</button>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
