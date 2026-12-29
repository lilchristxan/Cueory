import { useEffect, useRef, useState } from 'react';
import { watchMedia } from '../notebook/floating';
import { useStudySetDialog } from '../studyset/useStudySetDialog';
import { parseSet, type LabelSet } from '../labelit';
import type { Picture } from './Canvas';
import { Editor, ModeChoice } from './Editor';
import { MAX_PICTURE_BYTES, PICTURE_TYPES, fitPicture, readAsAddress } from './fitpicture';
import { Icon } from './icons';
import { Review } from './Review';
import { hasLabelItWork, type Sheet, type Step } from './work';
import {
  cardWords,
  cardsOf,
  createHistory,
  pushHistory,
  rate,
  redo,
  startSession,
  undo,
  type History,
  type Mode,
  type Rating,
  type Session,
  type Shape,
} from './model';

const LESSON = '/learn/study-skills';
/** The built-in picture's header until the student writes their own. */
const BUILT_IN_HEADER = 'House';

/** The built-in picture's four boxes become four rectangles, in shares of the picture. */
export function seedShapes(set: LabelSet): Shape[] {
  return set.labels.map((label) => ({ id: label.id, kind: 'rect', x: label.x / 100, y: label.y / 100, w: label.w / 100, h: label.h / 100 }));
}

/** The cueory logo at the top middle: brand v1.0 artwork, the Espresso file by day and the Ivory file in the evening. */
function Logo() {
  const widths = [480, 960, 1440];
  const set = (mode: 'light' | 'dark') => widths.map((w) => `/brand/v1/logo-full-${mode}-${w}.png ${w}w`).join(', ');
  return (
    <div className="li-logo-row">
      <a className="li-logo" href="/" aria-label="cueory home">
        <span className="logo">
          {(['light', 'dark'] as const).map((mode) => (
            <img
              key={mode}
              className={mode === 'light' ? 'logo-day' : 'logo-evening'}
              src={`/brand/v1/logo-full-${mode}-960.png`}
              srcSet={set(mode)}
              sizes="8rem"
              width={960}
              height={303}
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
    </div>
  );
}

async function readPicture(file: File): Promise<Picture> {
  const { src, width, height } = await fitPicture(await readAsAddress(file));
  return { src, alt: 'Your picture', width, height };
}

interface BoardProps {
  set: LabelSet;
  signInHref: string;
}

function Board({ set, signInHref }: BoardProps) {
  const [phone, setPhone] = useState(false);
  const builtIn: Picture = { src: set.image.src, alt: set.image.alt, width: set.image.width, height: set.image.height };
  const builtInSheet: Sheet = { boardId: 'occ-1', picture: builtIn, credit: set.image.credit, answers: {}, mode: 'all', header: BUILT_IN_HEADER, extra: '' };
  // Typing changes a sheet in place; only shapes and a whole new sheet (an import) are undo steps.
  const [sheets, setSheets] = useState<Sheet[]>(() => [builtInSheet]);
  const [history, setHistory] = useState<History<Step>>(() => createHistory({ sheet: 0, shapes: seedShapes(set) }));
  const [view, setView] = useState<'edit' | 'review'>('edit');
  const [session, setSession] = useState<Session>(() => startSession([]));
  const [settings, setSettings] = useState(false);
  const [problem, setProblem] = useState('');
  const counter = useRef(0);
  const file = useRef<HTMLInputElement>(null);
  const settingsButton = useRef<HTMLButtonElement>(null);

  useEffect(() => watchMedia('(max-width: 39.99rem)', setPhone), []);
  // Each screen starts at the top, so the logo and bar are in view after Study or Back to editing.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view]);

  const { shapes } = history.present;
  const sheet = sheets[history.present.sheet]!;
  const { picture, mode, header, extra } = sheet;
  const own = picture.src !== builtIn.src;
  const cards = cardsOf(shapes);
  const newId = (prefix: string) => `${prefix}${++counter.current}`;

  const updateSheet = (patch: Partial<Sheet>) =>
    setSheets((all) => all.map((one, i) => (i === history.present.sheet ? { ...one, ...patch } : one)));
  const setMode = (next: Mode) => updateSheet({ mode: next });
  const setHeader = (next: string) => updateSheet({ header: next });
  const setExtra = (next: string) => updateSheet({ extra: next });

  const startReview = () => {
    setSession(startSession(cards));
    setView('review');
    setSettings(false);
  };

  const choosePicture = (next: Picture, nextShapes: Shape[], isOwn: boolean) => {
    setSheets([{ ...builtInSheet, picture: next, credit: isOwn ? '' : set.image.credit, mode, header: isOwn ? '' : BUILT_IN_HEADER, extra }]);
    setHistory(createHistory({ sheet: 0, shapes: nextShapes }));
    setProblem('');
  };

  const onFile = async (chosen: File | undefined) => {
    if (!chosen) return;
    if (!PICTURE_TYPES.includes(chosen.type)) {
      setProblem('Choose a PNG, JPEG, WebP or GIF picture.');
      return;
    }
    if (chosen.size > MAX_PICTURE_BYTES) {
      setProblem('Choose a picture under 10 MB.');
      return;
    }
    try {
      choosePicture(await readPicture(chosen), [], true);
    } catch {
      setProblem('That picture could not be opened.');
    }
  };

  const studySet = useStudySetDialog('label-it', {
    current: {
      boards: [{
        id: sheet.boardId,
        picture: { ...picture, credit: sheet.credit },
        shapes,
        mode,
        header,
        extra,
        answers: sheet.answers,
      }],
      lastId: counter.current,
    },
    hasExistingWork: hasLabelItWork(sheet, shapes, builtInSheet, seedShapes(set)),
    returnFocus: settingsButton,
    onImport: ({ boards, lastId }) => {
      const imported = boards[0];
      if (!imported) return 'This study set has no Label it pictures to open.';
      counter.current = Math.max(counter.current, lastId);
      const { src, alt, width, height, credit } = imported.picture;
      setSheets([...sheets, {
        boardId: imported.id, picture: { src, alt: alt || 'Your picture', width, height }, credit,
        answers: imported.answers, mode: imported.mode, header: imported.header, extra: imported.extra,
      }]);
      setHistory(pushHistory(history, { sheet: sheets.length, shapes: imported.shapes }));
      setProblem('');
    },
  }, view === 'edit');

  const openStudySet = (tab: 'file' | 'export') => {
    // This button goes away with the popover, so the window gives focus back to Settings.
    settingsButton.current?.focus();
    setSettings(false);
    studySet.open({ tab });
  };

  const onSettingsKey = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape' && settings) {
      setSettings(false);
      settingsButton.current?.focus();
    }
  };

  const rated = (rating: Rating) => setSession(rate(session, rating));
  const reviewing = view === 'review';

  return (
    <div className="li-app" data-phone={phone || undefined} data-testid="labelit" onKeyDown={onSettingsKey}>
      <header data-study-bar>
      <Logo />
      <div className="li-bar">
        <div className="li-bar-group">
          {reviewing ? (
            <button type="button" className="li-round" aria-label="Back to editing" onClick={() => setView('edit')}>
              <Icon name="back" />
            </button>
          ) : (
            <a className="li-round" aria-label="Back to the lesson" href={LESSON}>
              <Icon name="back" />
            </a>
          )}
          <p className="li-title">Label it</p>
        </div>
        <div className="li-bar-group">
          {reviewing && session.queue.length > 0 && (
            <span className="li-count" data-testid="review-count">
              {phone ? `${Math.min(session.done + 1, session.total)} of ${session.total}` : `Card ${Math.min(session.done + 1, session.total)} of ${session.total}`}
            </span>
          )}
          <button
            ref={settingsButton}
            type="button"
            className="li-round"
            aria-label="Settings"
            aria-expanded={settings}
            aria-controls="li-settings"
            onClick={() => setSettings(!settings)}
          >
            <Icon name="settings" />
          </button>
          <a className="li-round" aria-label="Close" href={LESSON}>
            <Icon name="close" />
          </a>
        </div>
        {settings && (
          <div id="li-settings" className="li-popover" role="region" aria-label="Settings">
            {reviewing ? (
              <ModeChoice mode={mode} onMode={setMode} />
            ) : (
              <>
                <h2>Picture</h2>
                <div role="radiogroup" aria-label="Picture" className="li-modes">
                  <button type="button" role="radio" aria-checked={!own} className="li-option" onClick={() => choosePicture(builtIn, seedShapes(set), false)}>
                    <span className="li-radio" aria-hidden="true" />
                    Built-in picture
                  </button>
                  <button type="button" role="radio" aria-checked={own} className="li-option" onClick={() => file.current?.click()}>
                    <span className="li-radio" aria-hidden="true" />
                    Own picture
                  </button>
                </div>
                <input ref={file} type="file" hidden accept={PICTURE_TYPES.join(',')} aria-label="Choose a picture" data-testid="own-picture" onChange={(event) => { void onFile(event.target.files?.[0]); event.target.value = ''; }} />
                {problem && <p className="li-error" role="alert">{problem}</p>}
                {sheet.credit && <p className="li-credit">{sheet.credit}</p>}
                <h2>Study set</h2>
                <div className="li-modes">
                  <button type="button" className="li-option" onClick={() => openStudySet('file')}>Import</button>
                  <button type="button" className="li-option" onClick={() => openStudySet('export')}>Export study set</button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
      </header>

      {reviewing ? (
        <Review
          picture={picture}
          shapes={shapes}
          cards={cards}
          session={session}
          mode={mode}
          header={header}
          extra={extra}
          onRate={rated}
          onRestart={startReview}
          onEdit={() => setView('edit')}
        />
      ) : (
        <Editor
          picture={picture}
          shapes={shapes}
          onShapes={(next) => setHistory(pushHistory(history, { sheet: history.present.sheet, shapes: next }))}
          newId={newId}
          canUndo={history.past.length > 0}
          canRedo={history.future.length > 0}
          onUndo={() => setHistory(undo(history))}
          onRedo={() => setHistory(redo(history))}
          mode={mode}
          onMode={setMode}
          header={header}
          onHeader={setHeader}
          extra={extra}
          onExtra={setExtra}
          signInHref={signInHref}
          onStudy={startReview}
        />
      )}
      {studySet.node}
      <p className="sr-only" aria-live="polite">{reviewing ? '' : cardWords(cards.length)}</p>
    </div>
  );
}

/** Only our own site's paths, so a page can't point the board at another site. */
const isOwnPath = (src: string) => /^\/(?!\/)[\w\-./]+\.json$/.test(src);

/**
 * Label it, image occlusion: draw masks over a picture, then review one card per mask or group. Nothing is saved or
 * uploaded: the shapes, the header and an own picture live in this tab's memory only. The page passes the address of the
 * built-in set's JSON file; it is fetched after the page loads, so no label text is ever in the page's HTML.
 * Wire with client:only="react".
 */
export default function LabelItApp({ src, signInHref }: { src: string; signInHref: string }) {
  const [loaded, setLoaded] = useState<LabelSet | 'failed' | undefined>(undefined);

  useEffect(() => {
    if (!isOwnPath(src)) {
      setLoaded('failed');
      return;
    }
    let cancelled = false;
    fetch(src, { credentials: 'same-origin' })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((data: unknown) => {
        if (!cancelled) setLoaded(parseSet(data));
      })
      .catch(() => {
        if (!cancelled) setLoaded('failed');
      });
    return () => {
      cancelled = true;
    };
  }, [src]);

  if (loaded === 'failed') return <p role="alert" className="li-empty">This diagram could not be loaded. Please try again later.</p>;
  if (!loaded) return <p role="status" className="li-empty">Loading the diagram…</p>;
  return <Board set={loaded} signInHref={signInHref} />;
}
