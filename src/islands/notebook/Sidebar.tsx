import { useRef, useState } from 'react';
import { Icon } from './icons';
import { Menu, type MenuItem } from './Menu';
import { courses, childrenOf, searchPages, topPagesOf, untitled, type NotebookPage } from './pages';

interface Props {
  pages: NotebookPage[];
  currentId: string | null;
  trashOpen: boolean;
  onOpen: (id: string) => void;
  onNewPage: () => void;
  onAddChild: (parentId: string) => void;
  onOpenTrash: () => void;
  onImport: (file: File) => void;
  onExportAll: () => void;
  ioStatus?: string | null;
  rowMenu: (page: NotebookPage) => MenuItem[];
}

/** Courses as sections, one level of child pages under a page, Search and New page above, Trash below. */
export function Sidebar({ pages, currentId, trashOpen, onOpen, onNewPage, onAddChild, onOpenTrash, onImport, onExportAll, ioStatus, rowMenu }: Props) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const menuButton = useRef<HTMLButtonElement | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const results = searchPages(pages, query);

  const toggle = (id: string) =>
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const row = (page: NotebookPage, child: boolean) => {
    const kids = child ? [] : childrenOf(pages, page.id);
    const current = page.id === currentId && !trashOpen;
    const closed = collapsed.has(page.id);
    return (
      <li key={page.id} className="nb-row-item">
        <div className="nb-row" data-current={current ? '' : undefined} data-child={child ? '' : undefined}>
          {current ? <span className="nb-marker" aria-hidden="true" /> : null}
          {kids.length > 0 ? (
            <button type="button" className="nb-row-icon" aria-label={closed ? 'Expand' : 'Collapse'} aria-expanded={!closed} onClick={() => toggle(page.id)}>
              <Icon name={closed ? 'right' : 'down'} size={18} />
            </button>
          ) : (
            <span className="nb-row-icon" aria-hidden="true"><Icon name="page" size={18} /></span>
          )}
          <button type="button" className="nb-row-name" aria-current={current ? 'page' : undefined} onClick={() => onOpen(page.id)}>
            {page.title || untitled}
          </button>
          <span className="nb-row-actions">
            {!child ? (
              <button type="button" className="nb-icon-button" aria-label={`Add a page inside ${page.title || untitled}`} onClick={() => onAddChild(page.id)}>
                <Icon name="plus" />
              </button>
            ) : null}
            <button
              type="button"
              className="nb-icon-button"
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
                  if (reason === 'escape') menuButton.current?.focus();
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
    <nav className="nb-side" aria-label="Pages">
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
                  setQuery('');
                  setSearching(false);
                }
              }}
              ref={(node) => node?.focus()}
            />
          </div>
        ) : (
          <button type="button" className="nb-row nb-row-button" onClick={() => setSearching(true)}>
            <span className="nb-row-icon" aria-hidden="true"><Icon name="search" size={18} /></span>
            <span className="nb-row-label">Search</span>
          </button>
        )}
        <button type="button" className="nb-row nb-row-button" onClick={onNewPage}>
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
                  <button type="button" className="nb-row-name" onClick={() => { onOpen(page.id); setQuery(''); setSearching(false); }}>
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
            <div className="nb-section-title" aria-hidden="true">{course.name}</div>
            <ul className="nb-rows">{topPagesOf(pages, course.id).map((page) => row(page, false))}</ul>
          </div>
        ))
      )}

      <div className="nb-side-bottom">
        <input
          ref={fileInput}
          type="file"
          accept=".md,.markdown,.txt,.json"
          className="sr-only"
          aria-label="Import notebook file"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) onImport(file);
          }}
        />
        <button type="button" className="nb-row nb-row-button" onClick={() => fileInput.current?.click()}>
          <span className="nb-row-icon" aria-hidden="true"><Icon name="plus" size={18} /></span>
          <span className="nb-row-label">Import</span>
        </button>
        <button type="button" className="nb-row nb-row-button" onClick={onExportAll}>
          <span className="nb-row-icon" aria-hidden="true"><Icon name="page" size={18} /></span>
          <span className="nb-row-label">Export all</span>
        </button>
        {ioStatus ? <p className="nb-side-empty" role="status">{ioStatus}</p> : null}
        <button type="button" className="nb-row nb-row-button" aria-pressed={trashOpen} data-current={trashOpen ? '' : undefined} onClick={onOpenTrash}>
          {trashOpen ? <span className="nb-marker" aria-hidden="true" /> : null}
          <span className="nb-row-icon" aria-hidden="true"><Icon name="trash" size={18} /></span>
          <span className="nb-row-label">Trash</span>
        </button>
      </div>
    </nav>
  );
}
