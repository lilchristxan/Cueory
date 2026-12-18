import { useEffect, useRef, useState } from 'react';
import { watchMedia } from '../notebook/floating';
import { parseSet, type LabelSet } from '../labelit';
import type { Picture } from './Canvas';
import { Editor, ModeChoice } from './Editor';
import { Icon } from './icons';
import { Review } from './Review';
import {
  MAX_PICTURE_CHARS,
  capPictureSize,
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
const PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
/** The largest own picture, in bytes. It is read into this tab's memory only. */
const MAX_PICTURE_BYTES = 10_000_000;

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

function readPicture(file: File): Promise<Picture> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read'));
    reader.onload = () => {
      const raw = String(reader.result);
      const image = new Image();
      image.onerror = () => reject(new Error('open'));
      image.onload = () => {
        const size = capPictureSize(image.naturalWidth, image.naturalHeight);
        if (size.width === 0 || size.height === 0) {
          reject(new Error('open'));
          return;
        }
        if (size.width === image.naturalWidth && size.height === image.naturalHeight && raw.length <= MAX_PICTURE_CHARS) {
          resolve({ src: raw, alt: 'Your picture', width: image.naturalWidth, height: image.naturalHeight });
          return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = size.width;
        canvas.height = size.height;
        const context = canvas.getContext('2d');
        if (!context) {
          if (raw.length > MAX_PICTURE_CHARS) {
            reject(new Error('size'));
            return;
          }
          resolve({ src: raw, alt: 'Your picture', width: image.naturalWidth, height: image.naturalHeight });
          return;
        }
        // Lay see-through pictures on white paper (--picture-paper) before keeping as JPEG in tab memory only.
        const paper = getComputedStyle(document.documentElement).getPropertyValue('--picture-paper').trim();
        if (paper) {
          context.fillStyle = paper;
          context.fillRect(0, 0, size.width, size.height);
        }
        context.drawImage(image, 0, 0, size.width, size.height);
        // Without the paper token a JPEG would turn see-through parts black, so keep PNG then.
        const scaled = paper ? canvas.toDataURL('image/jpeg', 0.85) : canvas.toDataURL('image/png');
        if (scaled.length > MAX_PICTURE_CHARS) {
          reject(new Error('size'));
          return;
        }
        resolve({ src: scaled, alt: 'Your picture', width: size.width, height: size.height });
      };
      image.src = raw;
    };
    reader.readAsDataURL(file);
  });
}

interface BoardProps {
  set: LabelSet;
  signInHref: string;
}

function Board({ set, signInHref }: BoardProps) {
  const [phone, setPhone] = useState(false);
  const builtIn: Picture = { src: set.image.src, alt: set.image.alt, width: set.image.width, height: set.image.height };
  const [picture, setPicture] = useState<Picture>(builtIn);
  const [own, setOwn] = useState(false);
  const [history, setHistory] = useState<History<Shape[]>>(() => createHistory(seedShapes(set)));
  const [mode, setMode] = useState<Mode>('all');
  const [header, setHeader] = useState(BUILT_IN_HEADER);
  const [extra, setExtra] = useState('');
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

  const shapes = history.present;
  const cards = cardsOf(shapes);
  const newId = (prefix: string) => `${prefix}${++counter.current}`;

  const startReview = () => {
    setSession(startSession(cards));
    setView('review');
    setSettings(false);
  };

  const choosePicture = (next: Picture, nextShapes: Shape[], isOwn: boolean) => {
    setPicture(next);
    setOwn(isOwn);
    setHistory(createHistory(nextShapes));
    setHeader(isOwn ? '' : BUILT_IN_HEADER);
    setProblem('');
  };

  const onFile = async (chosen: File | undefined) => {
    if (!chosen) return;
    if (!PICTURE_TYPES.includes(chosen.type) || chosen.size > MAX_PICTURE_BYTES) {
      setProblem('Choose a PNG, JPEG, WebP or GIF picture under 10 MB.');
      return;
    }
    try {
      choosePicture(await readPicture(chosen), [], true);
    } catch {
      setProblem('That picture could not be opened.');
    }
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
                {!own && <p className="li-credit">{set.image.credit}</p>}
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
          onShapes={(next) => setHistory(pushHistory(history, next))}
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
