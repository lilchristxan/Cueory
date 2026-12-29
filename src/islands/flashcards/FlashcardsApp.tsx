import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { watchMedia } from '../notebook/floating';
import { saveCsv } from '../studyset/saveCsv';
import { useAnnounce } from '../studyset/useAnnounce';
import { useStudySetDialog } from '../studyset/useStudySetDialog';
import { getSupabase } from '../supabaseclient';
import { needsGuard } from '../../study-set/older/cells';
import { cardsToCsv } from './csv';
import { appendCards, deckName, filledCards, hasContent, newDeck, type Deck } from './deck';
import { ShortcutsDialog } from './Dialogs';
import { Editor } from './Editor';
import { Icon } from './icons';
import { Logo } from './Logo';
import { PrintSheets } from './PrintSheets';
import { Study } from './Study.tsx';
import { useStudyAs } from '../study-as/useStudyAs';

interface Props {
  /** Where Sign in and Sign in to save go. */
  signInHref: string;
}

type Access = 'checking' | 'signedOut' | 'signedIn';
type View = 'cards' | 'edit' | 'study';

/** A file name from the set's title. */
export const fileName = (title: string): string => `${title.trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'flashcards'}.csv`;

/**
 * The flashcards builder (Christian's approved boards, 6 Dec 2026): build a set, study it, export it as CSV and print it.
 * Nothing is saved: the set lives in this tab, so a signed-out student sees "Sign in to save" where the boards show
 * Save, and nothing is written to the browser. Saving to an account is a later pull request.
 */
export default function FlashcardsApp({ signInHref }: Props) {
  const [access, setAccess] = useState<Access>('checking');
  const [phone, setPhone] = useState(false);
  const [view, setView] = useState<View>('cards');
  const [deck, setDeck] = useState<Deck>(() => newDeck());
  const [menuOpen, setMenuOpen] = useState(false);
  const [live, setLive] = useAnnounce();
  const [problem, setProblem] = useState('');
  const [problemCount, setProblemCount] = useState(0);
  const importButton = useRef<HTMLButtonElement>(null);
  const importer = useStudySetDialog('flashcards', {
    current: deck,
    returnFocus: importButton,
    // Added after the cards that are there. The title comes along only when this set has none.
    onImport: (added) => {
      const next = appendCards(deck, added.cards);
      setDeck(deck.title.trim() ? next : { ...next, title: added.title });
      setProblem('');
      const count = added.cards.length;
      setLive(`${count} ${count === 1 ? 'card' : 'cards'} imported.`);
    },
  }, view === 'edit');
  const [keysOpen, setKeysOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const studyAs = useStudyAs(phone, menuButton, view === 'edit', () => ({ tool: 'cards', deck }));

  useEffect(() => watchMedia('(max-width: 39.99rem)', setPhone), []);

  useEffect(() => {
    let live = true;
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
  }, []);

  // Nothing is kept, so leaving the page with writing on it asks first.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!hasContent(deck)) return;
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [deck]);

  const cards = filledCards(deck);
  const canUse = cards.length > 0;

  const closeMenu = useCallback((refocus: boolean) => {
    setMenuOpen(false);
    if (refocus) menuButton.current?.focus();
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (menu.current?.contains(target) || menuButton.current?.contains(target)) return;
      setMenuOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [menuOpen]);

  const menuKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu(true);
    } else if (event.key === 'Tab') {
      // Back to the button first, so Tab carries on from there and not from where the menu sat in the page.
      closeMenu(true);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      items[(at + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      items[event.key === 'Home' ? 0 : items.length - 1]?.focus();
    }
  };

  const warnEmpty = () => {
    setProblem('Add a card first.');
    setProblemCount((n) => n + 1);
  };

  const updateDeck = useCallback((next: Deck) => {
    setDeck(next);
    setProblem('');
  }, []);

  const exportCsv = () => {
    closeMenu(true);
    if (!canUse) return warnEmpty();
    void saveCsv(fileName(deck.title), () => (cards.some(({ front, back }) => needsGuard(front) || needsGuard(back)) ? importer.older() : `\uFEFF${cardsToCsv(cards)}`));
  };

  const print = () => {
    closeMenu(true);
    if (!canUse) {
      warnEmpty();
      return;
    }
    window.print();
  };

  const openStudyAs = () => {
    closeMenu(true);
    if (!canUse) {
      warnEmpty();
      return;
    }
    studyAs.open();
  };

  const startNew = () => {
    studyAs.forget();
    setProblem('');
    setDeck(newDeck());
    setView('edit');
  };

  const leaveEdit = () => {
    if (hasContent(deck) && !window.confirm('Discard this set? It has not been saved.')) return;
    studyAs.forget();
    setProblem('');
    setDeck(newDeck());
    setView('cards');
  };

  const study = () => {
    if (!canUse) {
      warnEmpty();
      return;
    }
    setView('study');
  };

  if (access === 'checking') return <div className="fc-app" data-phone={phone ? '' : undefined} aria-busy="true" />;

  const keysButton = (
    <button type="button" className="fc-icon-button" aria-label="Keyboard shortcuts" aria-haspopup="dialog" onClick={() => setKeysOpen(true)}>
      <Icon name="keyboard" />
    </button>
  );
  const moreButton = (
    <button ref={menuButton} type="button" className="fc-icon-button" aria-label="More actions" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
      <Icon name="more" />
    </button>
  );
  const saveButton =
    access === 'signedIn' ? (
      <button type="button" className="fc-button" aria-disabled="true">Save</button>
    ) : (
      <a className="fc-button" href={signInHref}>Sign in to save</a>
    );
  const studyButton = (
    <button type="button" className="fc-button" data-quiet aria-disabled={canUse ? undefined : true} onClick={study}>Study</button>
  );

  const crumbs = (
    <nav aria-label="Breadcrumb" className="fc-crumbs">
      <ol>
        {view === 'cards' ? (
          <>
            <li><a href="/learn">Learn</a><span aria-hidden="true">/</span></li>
            <li aria-current="page"><span className="fc-crumb-now">Cards</span></li>
          </>
        ) : (
          <>
            <li><button type="button" className="fc-crumb-link" onClick={leaveEdit}>Cards</button><span aria-hidden="true">/</span></li>
            <li aria-current="page"><span className="fc-crumb-now">{deckName(deck)}</span></li>
          </>
        )}
      </ol>
    </nav>
  );

  const backControl =
    view === 'cards' ? (
      <a className="fc-icon-button" href="/learn" aria-label="Back to Learn"><Icon name="back" /></a>
    ) : (
      <button type="button" className="fc-icon-button" aria-label="Back to Cards" onClick={leaveEdit}>
        <Icon name="back" />
      </button>
    );

  return (
    <>
      <div className="fc-app" hidden={studyAs.studying} data-phone={phone ? '' : undefined} data-view={view} data-testid="flashcards-app">
        <header className="fc-bar" data-study-bar>
          {backControl}
          {phone ? null : crumbs}
          <span className="fc-spacer" />
          {keysButton}
          {view === 'edit' ? (
            <>
              {phone ? null : (
                <>
                  <span className="fc-gap" />
                  {studyButton}
                  <span className="fc-gap" />
                  {saveButton}
                </>
              )}
              {moreButton}
            </>
          ) : null}
          {/* On a phone the words would reach under the centred logo, so the pencil stands alone and keeps the name. */}
          {view === 'study' ? (
            <button type="button" className={phone ? 'fc-icon-button' : 'fc-button'} data-quiet={phone ? undefined : true}
              aria-label={phone ? 'Edit set' : undefined} onClick={() => setView('edit')}>
              <Icon name="edit" />
              {phone ? null : 'Edit set'}
            </button>
          ) : null}
          <Logo />
          {menuOpen && view === 'edit' ? (
            <div ref={menu} className="fc-menu" role="menu" aria-label="More actions" onKeyDown={menuKeys}>
              <div className="fc-menu-title" aria-hidden="true">Export</div>
              <button type="button" role="menuitem" className="fc-menu-item" aria-disabled={canUse ? undefined : true} onClick={() => void exportCsv()}>
                <Icon name="file" />
                CSV
              </button>
              <div className="fc-menu-rule" aria-hidden="true" />
              <button type="button" role="menuitem" className="fc-menu-item" aria-disabled={canUse ? undefined : true} onClick={print}>
                <Icon name="print" />
                Print
              </button>
              <div className="fc-menu-rule" aria-hidden="true" />
              <button type="button" role="menuitem" className="fc-menu-item" aria-disabled={canUse ? undefined : true} onClick={openStudyAs}>
                <Icon name="shuffle" />
                Study this set as…
              </button>
            </div>
          ) : null}
        </header>
        <div className="fc-body">
          {view === 'cards' ? (
            <div className="fc-landing">
              <div className="fc-panel">
                <h1>Cards</h1>
                <div className="fc-panel-actions">
                  <button type="button" className="fc-button" data-large onClick={startNew}>
                    <Icon name="plus" />
                    New set
                  </button>
                  {access === 'signedIn' ? null : (
                    <a className="fc-button" data-quiet data-large href={signInHref}>Sign in</a>
                  )}
                </div>
              </div>
            </div>
          ) : null}
          {view === 'edit' && problem ? <p key={problemCount} className="fc-error" role="alert" data-testid="flashcards-problem">{problem}</p> : null}
          {view === 'edit' ? <Editor deck={deck} onChange={updateDeck} onImport={() => importer.open()} importButton={importButton} phone={phone} /> : null}
          {view === 'study' ? <Study cards={cards} /> : null}
        </div>
        {view === 'edit' && phone ? (
          <div className="fc-bottom">
            {studyButton}
            {saveButton}
          </div>
        ) : null}
        <p className="sr-only" role="status" data-testid="flashcards-live">{live}</p>
        {importer.node}
        {keysOpen ? <ShortcutsDialog onClose={() => setKeysOpen(false)} /> : null}
      </div>
      {studyAs.screen}
      <PrintSheets deck={deck} />
    </>
  );
}
