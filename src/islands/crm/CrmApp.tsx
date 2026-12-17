import { useEffect, useId, useMemo, useRef, useState } from 'react';
import PrintLogo from '../PrintLogo';
import { REFUSAL_SENTENCE } from '../adminflags';
import '../../styles/crm.css';
import { GroupTable, LineChart, Spark } from './Charts';
import { DAY_CHOICES, type Days } from './interpret';
import { loadScreen, type Loaded } from './load';
import { liveSource } from './live';
import { sampleSource } from './source';
import { SCREENS, daysFor, isScreenId, pitchText, type KitView, type ScreenId, type ScreenView, type StatView } from './view';

const control = 'crm-btn';

/** Plain line icons for the card headers; decorative, so hidden from screen readers. */
const ICONS: Record<string, string> = {
  visits: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z',
  pageviews: 'M6 3h9l4 4v14H6zM14 3v5h5',
  launch: 'M4 6h16v12H4zM4 7l8 6 8-6',
  accounts: 'M12 4a4 4 0 100 8 4 4 0 000-8zM4 20c1-4 4-6 8-6s7 2 8 6',
  learners: 'M3 9l9-5 9 5-9 5zM7 12v5c3 2 7 2 10 0v-5',
  flags: 'M6 21V4M6 5h12l-2 4 2 4H6',
  messages: 'M4 5h16v11H9l-5 4z',
  money: 'M12 3v18M16 7c-1-1.500-3-2-4-2-2 0-4 1-4 3s2 3 4 3 4 1 4 3-2 3-4 3c-1.500 0-3-.500-4-2',
  default: 'M4 20V10M10 20V4M16 20v-8M22 20H2',
};
const iconFor = (id: string) => (id.startsWith('money') ? ICONS.money : id.includes('flag') ? ICONS.flags : id.includes('message') ? ICONS.messages : id.includes('launch') ? ICONS.launch : id.includes('account') ? ICONS.accounts : id.includes('learner') ? ICONS.learners : id.includes('pageview') ? ICONS.pageviews : id.includes('visit') ? ICONS.visits : ICONS.default);
function Icon({ id }: { id: string }) {
  return (
    <span className="crm-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" focusable="false"><path d={iconFor(id)} /></svg>
    </span>
  );
}

const readHash = (): ScreenId => {
  const h = typeof window === 'undefined' ? '' : window.location.hash.replace(/^#/, '');
  return isScreenId(h) ? h : 'overview';
};

/** The counted dates are never shown (the period switch says it); with sample data the estimate note moves to the SAMPLE line. */
function Notes({ notes, className = '', testid = 'notes', hideEstimated = false }: { notes: ReadonlyArray<{ kind: string; text: string }>; className?: string; testid?: string; hideEstimated?: boolean }) {
  const shown = notes.filter((n) => n.kind !== 'range' && !(hideEstimated && n.kind === 'estimated'));
  if (shown.length === 0) return null;
  return (
    <ul className={`crm-notes ${className}`} data-testid={testid}>
      {shown.map((n) => <li key={n.text} data-note={n.kind}>{n.text}</li>)}
    </ul>
  );
}

/** "up 12.5%" shows as "↑ 12.5%"; the full wording stays as screen-reader text. */
const shortWords = (words: string) => words.replace(/^(up|down) /, '');

function Trend({ s, days, className = '' }: { s: StatView; days: number; className?: string }) {
  const compared = s.trend.direction === 'up' || s.trend.direction === 'down';
  return (
    <p className={`crm-chip ${className}`} data-testid="stat-trend">
      <span aria-hidden="true">{s.trend.arrow} {shortWords(s.trend.words)}</span>
      <span className="sr-only">{s.trend.words}{compared ? ` vs the previous ${days} days` : ''}</span>
    </p>
  );
}

/** The one number a screen is about: big, with its trend. */
function Focal({ s, days, children }: { s: StatView; days: number; children?: React.ReactNode }) {
  return (
    <section aria-labelledby={`stat-${s.id}`} className="crm-card crm-card-focal" data-testid="focal">
      <div className="crm-card-head"><Icon id={s.id} /><h2 id={`stat-${s.id}`} className="crm-label">{s.label}</h2></div>
      <div className="crm-figure"><p className="crm-value" data-testid="stat-value">{s.value}</p><Trend s={s} days={days} /></div>
      <Notes notes={s.notes} />
      {children}
    </section>
  );
}

/** A small supporting number: label, value and trend. */
function Tile({ s, days }: { s: StatView; days: number }) {
  return (
    <li className="crm-card" data-testid="stat">
      <div className="crm-card-head"><Icon id={s.id} /><p className="crm-label">{s.label}</p></div>
      <div className="crm-figure"><p className="crm-value" data-testid="stat-value">{s.value}</p><Trend s={s} days={days} /></div>
      {s.spark && <Spark points={s.spark} />}
      <Notes notes={s.notes} />
    </li>
  );
}

/** A real button that shows or hides plain-language help, so the first view is numbers, not paragraphs. */
function Disclosure({ label, children }: { label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <section className="print:hidden" data-testid="disclosure">
      <button type="button" className={`${control} gap-2`} aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        <span aria-hidden="true">{open ? '−' : '+'}</span>
        {label}
      </button>
      <div id={id} hidden={!open} className="mt-3 max-w-3xl">{children}</div>
    </section>
  );
}

/** Net money this month with its in and out bars (the overview). */
function MoneyCard({ s }: { s: StatView }) {
  return (
    <section aria-labelledby={`stat-${s.id}`} className="crm-card crm-card-money" data-testid="stat">
      <div className="crm-card-head"><Icon id={s.id} /><h2 id={`stat-${s.id}`} className="crm-label">{s.label}</h2></div>
      <p className="crm-value" data-testid="stat-value">{s.value}</p>
      {s.bars?.map((b) => (
        <div key={b.label} className="crm-bar-row">
          <div><span>{b.label}</span><b>{b.value}</b></div>
          <svg viewBox="0 0 100 1" preserveAspectRatio="none" className="crm-bar" aria-hidden="true" focusable="false">
            <rect x={0} y={0} width={100} height={1} className="crm-bar-track" />
            <rect x={0} y={0} width={Math.max(1, Math.round(b.fraction * 100))} height={1} className="crm-bar-fill" data-tone={b.tone} />
          </svg>
        </div>
      ))}
    </section>
  );
}

function ScreenBody({ view, flagsHref, days, sample }: { view: ScreenView; flagsHref: string; days: number; sample: boolean }) {
  const money = view.supporting.find((t) => t.bars);
  const tiles = view.supporting.filter((t) => t !== money);
  const chart = view.series && view.series.points.length > 0
    ? <LineChart id={`chart-${view.series.id}`} label={view.series.label} noun={view.series.noun} points={view.series.points} />
    : null;
  return (
    <>
      <div className={money ? 'crm-grid crm-grid-overview' : 'crm-grid'}>
        <Focal s={view.focal} days={days}>{chart}</Focal>
        {money && <MoneyCard s={money} />}
      </div>
      {(money && tiles.length > 3 ? [tiles.slice(0, 3), tiles.slice(3)] : [tiles]).filter((g) => g.length > 0).map((g, i) => (
        <ul key={i} className="crm-grid crm-grid-tiles list-none p-0" data-many={g.length > 3 ? '' : undefined}>{g.map((s) => <Tile key={s.id} s={s} days={days} />)}</ul>
      ))}
      {view.id === 'messages' && (
        <p className="crm-section">
          <a href={flagsHref} className={`${control} underline underline-offset-4`} data-testid="open-flags">Review the reports</a>
        </p>
      )}
      {view.tables.length > 0 && <div className="crm-section-grid">{view.tables.map((t) => <div key={t.id} className="crm-card"><GroupTable view={t} /></div>)}</div>}
      <Notes notes={view.notes} className="crm-section" testid="screen-notes" hideEstimated={sample} />
    </>
  );
}

function SponsorKit({ kit, sample }: { kit: KitView; sample: boolean }) {
  const [copied, setCopied] = useState<'idle' | 'done' | 'blocked'>('idle');
  const text = pitchText(kit, sample);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied('done');
    } catch {
      setCopied('blocked');
    }
  };
  return (
    <article data-crm-kit data-testid="sponsor-kit">
      <PrintLogo />
      {sample && <p className="hidden print:block print:font-medium" data-testid="kit-sample-print">SAMPLE DATA: made-up numbers, not for sharing.</p>}
      <p className="crm-soft print:text-black" data-testid="kit-range">Last {kit.days} days · {kit.range}</p>
      <section aria-labelledby="kit-pitch" className="crm-section print:hidden">
        <h2 id="kit-pitch" className="crm-section-title">Pitch</h2>
        <p className="crm-card mt-2" data-testid="pitch-text">{text}</p>
        <div className="mt-3 flex flex-wrap gap-3">
          <button type="button" className={control} onClick={copy} data-testid="copy-pitch">Copy as text</button>
          <button type="button" className={control} onClick={() => window.print()} data-testid="print-kit">Print the media kit</button>
        </div>
        <p role="status" className="crm-status mt-2 min-h-6 text-sm">
          {copied === 'done' ? 'Copied. Paste it into your email.' : copied === 'blocked' ? 'Copying was blocked here. Select the paragraph above and copy it.' : ''}
        </p>
      </section>
      <h2 className="crm-section crm-section-title print:hidden">The numbers</h2>
      <dl className="crm-grid crm-grid-tiles m-0 mt-2 print:mt-3 print:grid-cols-4 print:gap-2" data-many="">
        {kit.rows.map((r) => (
          <div key={r.id} className="crm-card print:border-0 print:border-b print:p-0 print:pb-1" data-testid="kit-row">
            <dt className="crm-label print:text-black">{r.label}</dt>
            <dd className="crm-value m-0 print:text-base" data-testid="kit-value">{r.value}</dd>
            {!r.withheld && <dd className="crm-chip m-0 mt-2"><span aria-hidden="true">{r.arrow} {shortWords(r.trendWords)}</span><span className="sr-only">{r.trendWords}{/^(up|down) /.test(r.trendWords) ? ` vs the previous ${kit.days} days` : ''}</span></dd>}
            {r.estimated && <dd className="crm-soft m-0">Estimated</dd>}
          </div>
        ))}
      </dl>
      <div className="mt-6 print:hidden" data-testid="kit-meanings">
        <Disclosure label="What each word means">
          <dl className="m-0 space-y-2">
            {kit.definitions.map((d) => <div key={d.term}><dt className="font-medium">{d.term}</dt><dd className="crm-soft m-0">{d.text}</dd></div>)}
          </dl>
        </Disclosure>
      </div>
      <div className="crm-section-grid print:mt-3 print:grid-cols-4 print:gap-3 print:text-sm">
        {kit.tables.map((t) => <div key={t.id} className="crm-card print:border-0 print:p-0"><GroupTable view={t} /></div>)}
      </div>
      <section aria-labelledby="kit-inventory" className="crm-section print:mt-3">
        <h2 id="kit-inventory" className="crm-section-title">Available to sponsors</h2>
        {kit.inventory.length === 0 ? (
          <p className="crm-soft mt-2">No page-view numbers yet.</p>
        ) : (
          <ul className="m-0 mt-2 grid list-none gap-x-8 gap-y-2 p-0 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-4 print:gap-2">
            {kit.inventory.map((i) => (
              <li key={i.key} className="crm-rule pb-2" data-testid="kit-inventory">{i.label}: {i.perDay} page views a day <span className="crm-soft print:hidden">({i.total} in the period)</span></li>
            ))}
            {kit.gameLine && <li className="crm-rule pb-2">{kit.gameLine.label}: {kit.gameLine.value} <span className="crm-soft">(estimated)</span></li>}
          </ul>
        )}
      </section>
      <Notes notes={kit.notes} className="mt-6 print:mt-2 print:text-xs print:text-black" testid="screen-notes" hideEstimated={sample} />
    </article>
  );
}

/**
 * The owner-only CRM (docs/crm/PLAN.md). One page with hash screens (#audience, #sponsor-kit...) so the phone's back
 * button works and printing the sponsor kit needs no second page. Nothing is drawn until the database has let the
 * visitor in; a refused visitor sees one sentence and no numbers.
 */
export default function CrmApp({ live = false }: { live?: boolean }) {
  // The preview page draws labeled sample answers; /admin asks the database, which decides who the owner is.
  const source = useMemo(() => (live ? liveSource() : sampleSource), [live]);
  const [screen, setScreen] = useState<ScreenId>('overview');
  const [days, setDays] = useState<Days>(30);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [admitted, setAdmitted] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const navList = useRef<HTMLUListElement>(null);

  useEffect(() => {
    setScreen(readHash());
    const on = () => { moved.current = true; setScreen(readHash()); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  useEffect(() => {
    let live = true;
    setLoaded(null);
    loadScreen(source, screen, days).then((r) => {
      if (!live) return;
      if (r.kind === 'screen' || r.kind === 'kit') setAdmitted(true);
      setLoaded(r);
    });
    return () => { live = false; };
  }, [source, screen, days, attempt]);

  useEffect(() => {
    if (!admitted) return;
    let live = true;
    source.openFlags().then((r) => { if (live) setOpen(r.kind === 'ok' ? r.open : null); }, () => {});
    return () => { live = false; };
  }, [source, admitted]);

  // Keep the current screen's pill in view when the row scrolls sideways (instant, so reduced motion is respected).
  useEffect(() => {
    const el = navList.current?.querySelector<HTMLElement>('[aria-current="page"]');
    const row = navList.current;
    if (el && row) row.scrollLeft = Math.max(0, el.offsetLeft - (row.clientWidth - el.offsetWidth) / 2);
  }, [screen, admitted]);

  useEffect(() => {
    if (moved.current && loaded && (loaded.kind === 'screen' || loaded.kind === 'kit')) heading.current?.focus();
  }, [loaded]);

  if (loaded?.kind === 'refused') return <div className="crm"><h1 className="crm-title">{REFUSAL_SENTENCE}</h1></div>;
  if (!admitted) {
    return loaded?.kind === 'failed' ? (
      <div className="crm">
        <h1 className="crm-title">The numbers could not be loaded.</h1>
        <button type="button" className={`${control} mt-4`} onClick={() => setAttempt((n) => n + 1)}>Try again</button>
      </div>
    ) : <div className="crm"><p role="status" className="crm-status">Loading…</p></div>;
  }

  const current = SCREENS.find((s) => s.id === screen) ?? SCREENS[0];
  const choices = daysFor(current.id);
  const shownDays = choices.includes(days) ? days : choices[0];
  const shownNotes = loaded?.kind === 'kit' ? loaded.kit.notes : loaded?.kind === 'screen' ? loaded.view.notes : [];
  const sampleNote = shownNotes.filter((n) => n.kind === 'estimated').map((n) => n.text).join(' ');
  return (
    <div className="crm">
      {source.sample && (
        <p className="crm-sample print:hidden" data-testid="sample-banner">
          <strong>SAMPLE</strong> Made-up numbers. Nothing here is real.{sampleNote && ` ${sampleNote}`}
        </p>
      )}
      <nav aria-label="CRM sections" className="crm-nav @container print:hidden" data-testid="crm-nav">
        <ul ref={navList} className="crm-nav-list flex-nowrap overflow-x-auto crm-wide:flex-wrap crm-wide:overflow-visible @max-crm-narrow:flex-wrap @max-crm-narrow:overflow-visible" data-testid="crm-nav-list">
          {SCREENS.map((s) => (
            <li key={s.id}>
              <a href={`#${s.id}`} aria-current={s.id === current.id ? 'page' : undefined} className="crm-pill" data-testid={`nav-${s.id}`}>
                {s.label}
                {s.id === 'messages' && open !== null && open > 0 && (
                  <span className="crm-badge" data-testid="open-badge">{open}<span className="sr-only"> reports waiting</span></span>
                )}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <div className="crm-head">
        {(loaded?.kind === 'screen' || loaded?.kind === 'kit')
          ? <h1 ref={heading} tabIndex={-1} className={`crm-title print:mt-0 ${loaded.kind === 'kit' ? 'print:sr-only' : ''}`}>{loaded.kind === 'kit' ? loaded.kit.title : loaded.view.title}</h1>
          : <span />}
        {choices.length > 0 && (
          <fieldset className="crm-period print:hidden" data-testid="period">
            <legend className="sr-only">Period</legend>
            {DAY_CHOICES.filter((p) => choices.includes(p)).map((p) => (
              <label key={p}>
                <input type="radio" name="crm-period" value={p} checked={shownDays === p} onChange={() => setDays(p)} />
                {p} days
              </label>
            ))}
          </fieldset>
        )}
      </div>
      {loaded === null && <p role="status" className="crm-status mt-8">Loading…</p>}
      {loaded?.kind === 'failed' && (
        <div className="mt-8">
          <h1 className="crm-title">The numbers could not be loaded.</h1>
          <button type="button" className={`${control} mt-4`} onClick={() => setAttempt((n) => n + 1)}>Try again</button>
        </div>
      )}
      {(loaded?.kind === 'screen' || loaded?.kind === 'kit') && (
        loaded.kind === 'kit' ? <SponsorKit kit={loaded.kit} sample={source.sample} /> : <ScreenBody view={loaded.view} flagsHref={source.flagsHref} days={shownDays} sample={source.sample} />
      )}
    </div>
  );
}
