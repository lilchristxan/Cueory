import { useEffect, useRef, useState } from 'react';
import { focusIfLost } from './focus';
import { Icon } from './icons';
import { Menu, type MenuItem } from './Menu';
import { courses, childrenOf, findPage, searchPages, topPagesOf, untitled, type NotebookPage } from './pages';
import { foldLabel, isOpen, pageKey, sectionKey, toggleFold, unfold, type Folded } from './sidebarfold';

interface Props {
  pages: NotebookPage[];
  currentId: string | null;
  trashOpen: boolean;
  onOpen: (id: string) => void;
  onNewPage: () => void;
  onOpenTrash: () => void;
  onImport: (file: File) => void;
  onExportAll: () => void;
  ioStatus?: string | null;
  rowMenu: (page: NotebookPage) => MenuItem[];
}

/** Courses as sections, one level of child pages under a page, Search and New page above, Trash below. */
export function Sidebar({ pages, currentId, trashOpen, onOpen, onNewPage, onOpenTrash, onImport, onExportAll, ioStatus, rowMenu }: Props) {
  const [folded, setFolded] = useState<Folded>(new Set());
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const menuButton = useRef<HTMLButtonElement | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const latest = useRef(pages);
  latest.current = pages;
  const nav = useRef<HTMLElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const newPageButton = useRef<HTMLButtonElement>(null);
  const results = searchPages(pages, query);

  /** Closing the search removes the box (or the result) that had focus, so focus goes back to the Search button. */
  const closeSearch = () => {
    setQuery('');
    setSearching(false);
    focusIfLost(() => searchButton.current);
  };

  /**
   * Moving or deleting a page takes its row away. Focus follows the moved page (or goes to its notebook, when that is folded);
   * after a delete it goes to the next row, the one before, or New page when no row is left.
   */
  const keepPlace = (page: NotebookPage) => {
    const options = () => [...(nav.current?.querySelectorAll<HTMLElement>('[data-options-for]') ?? [])];
    const before = options().map((button) => button.dataset.optionsFor!);
    const at = before.indexOf(page.id);
    const order = [page.id, ...before.slice(at + 1), ...before.slice(0, Math.max(at, 0)).reverse()];
    focusIfLost(() => {
      const now = new Map(options().map((button) => [button.dataset.optionsFor!, button]));
      const moved = findPage(latest.current, page.id);
      if (moved && !moved.trashed && !now.has(moved.id)) return nav.current?.querySelector<HTMLElement>(`[data-fold="${moved.courseId}"]`);
      return order.map((id) => now.get(id)).find(Boolean) ?? newPageButton.current;
    });
  };

  const toggle = (key: string) => setFolded((previous) => toggleFold(previous, key));

  // A page that is open or just made inside a folded parent or notebook must be visible.
  // Keyed on the open page's place, not on `pages`, so typing in a page never reopens a section the student folded.
  const openPage = currentId ? findPage(pages, currentId) : undefined;
  const openPlace = openPage && !openPage.trashed ? `${openPage.id}\u0000${openPage.courseId}\u0000${openPage.parentId ?? ''}` : '';
  useEffect(() => {
    if (!openPlace) return;
    const [, courseId, parentId] = openPlace.split('\u0000');
    setFolded((previous) => unfold(previous, [sectionKey(courseId), ...(parentId ? [pageKey(parentId)] : [])]));
  }, [openPlace]);

  const row = (page: NotebookPage, child: boolean) => {
    const kids = child ? [] : childrenOf(pages, page.id);
    const current = page.id === currentId && !trashOpen;
    const closed = !isOpen(folded, pageKey(page.id));
    const name = page.title || untitled;
    return (
      <li key={page.id} className="nb-row-item">
        <div className="nb-row" data-current={current ? '' : undefined} data-child={child ? '' : undefined}>
          {current ? <span className="nb-marker" aria-hidden="true" /> : null}
          {kids.length > 0 ? (
            <button type="button" className="nb-row-icon" aria-label={foldLabel(!closed, name)} aria-expanded={!closed} onClick={() => toggle(pageKey(page.id))}>
              <Icon name={closed ? 'plus' : 'minus'} size={18} />
            </button>
          ) : (
            <span className="nb-row-icon" aria-hidden="true"><Icon name="page" size={18} /></span>
          )}
          <button type="button" className="nb-row-name" aria-current={current ? 'page' : undefined} onClick={() => onOpen(page.id)}>
            {page.title || untitled}
          </button>
          <span className="nb-row-actions">
            <button
              type="button"
              className="nb-icon-button"
              data-options-for={page.id}
              aria-label={`Page options for ${page.title || untitled}`}
              aria-haspopup="menu"
              aria-expanded={menuFor === page.id}
              onClick={(event) => {
                menuButton.current = event.currentTarget;
                setMenuFor(menuFor === page.id ? null : page.id);
              }}
            >
              <Icon name="dots" />
            </button>
          </span>
          {menuFor === page.id ? (
            <div className="nb-row-menu">
              <Menu
                label={`Page options for ${page.title || untitled}`}
                items={rowMenu(page)}
                ignore={menuButton}
                onClose={(reason) => {
                  setMenuFor(null);
                  if (reason === 'escape' || reason === 'select') menuButton.current?.focus();
                  if (reason === 'select') keepPlace(page);
                }}
              />
            </div>
          ) : null}
        </div>
        {kids.length > 0 && !closed ? <ul className="nb-rows">{kids.map((kid) => row(kid, true))}</ul> : null}
      </li>
    );
  };

  return (
    <nav ref={nav} className="nb-side" aria-label="Pages">
      <div className="nb-side-top">
        {searching ? (
          <div className="nb-row">
            <span className="nb-row-icon" aria-hidden="true"><Icon name="search" size={18} /></span>
            <input
              className="nb-search"
              type="search"
              aria-label="Search pages"
              autoComplete="off"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.stopPropagation();
                  closeSearch();
                }
              }}
              autoFocus
            />
          </div>
        ) : (
          <button ref={searchButton} type="button" className="nb-row nb-row-button" onClick={() => setSearching(true)}>
            <span className="nb-row-icon" aria-hidden="true"><Icon name="search" size={18} /></span>
            <span className="nb-row-label">Search</span>
          </button>
        )}
        <button ref={newPageButton} type="button" className="nb-row nb-row-button" onClick={onNewPage}>
          <span className="nb-row-icon" aria-hidden="true"><Icon name="plus" size={18} /></span>
          <span className="nb-row-label">New page</span>
        </button>
      </div>

      {searching && query.trim() ? (
        <div className="nb-results" role="group" aria-label="Search results">
          {results.length === 0 ? <p className="nb-side-empty" role="status">No pages found</p> : null}
          <ul className="nb-rows">
            {results.map((page) => (
              <li key={page.id} className="nb-row-item">
                <div className="nb-row" data-current={page.id === currentId && !trashOpen ? '' : undefined}>
                  <span className="nb-row-icon" aria-hidden="true"><Icon name="page" size={18} /></span>
                  <button type="button" className="nb-row-name" onClick={() => { onOpen(page.id); closeSearch(); }}>
                    {page.title || untitled}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        courses.map((course) => (
          <div key={course.id} className="nb-section" role="group" aria-label={course.name}>
            <div className="nb-section-title">
              <button type="button" className="nb-row-icon" data-fold={course.id} aria-label={foldLabel(isOpen(folded, sectionKey(course.id)), course.name)} aria-expanded={isOpen(folded, sectionKey(course.id))} onClick={() => toggle(sectionKey(course.id))}>
                <Icon name={isOpen(folded, sectionKey(course.id)) ? 'minus' : 'plus'} size={18} />
              </button>
              <span aria-hidden="true">{course.name}</span>
            </div>
            {isOpen(folded, sectionKey(course.id)) ? <ul className="nb-rows">{topPagesOf(pages, course.id).map((page) => row(page, false))}</ul> : null}
          </div>
        ))
      )}

      <div className="nb-side-bottom">
        <input
          ref={fileInput}
          type="file"
          accept=".md,.markdown,.txt,.json,.csv,.tsv"
          className="sr-only"
          tabIndex={-1}
          aria-label="Import notebook file"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) onImport(file);
          }}
        />
        <button type="button" className="nb-row nb-row-button" aria-describedby={ioStatus ? 'nb-import-error' : undefined} onClick={() => fileInput.current?.click()}>
          <span className="nb-row-icon" aria-hidden="true"><Icon name="plus" size={18} /></span>
          <span className="nb-row-label">Import</span>
        </button>
        <button type="button" className="nb-row nb-row-button" onClick={onExportAll}>
          <span className="nb-row-icon" aria-hidden="true"><Icon name="page" size={18} /></span>
          <span className="nb-row-label">Export all</span>
        </button>
        {ioStatus ? <p id="nb-import-error" className="nb-side-empty" role="alert">{ioStatus}</p> : null}
        <button type="button" className="nb-row nb-row-button" aria-pressed={trashOpen} data-current={trashOpen ? '' : undefined} onClick={onOpenTrash}>
          {trashOpen ? <span className="nb-marker" aria-hidden="true" /> : null}
          <span className="nb-row-icon" aria-hidden="true"><Icon name="trash" size={18} /></span>
          <span className="nb-row-label">Trash</span>
        </button>
      </div>
    </nav>
  );
}
