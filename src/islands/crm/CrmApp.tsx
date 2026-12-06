import { useEffect, useId, useMemo, useRef, useState } from 'react';
import PrintLogo from '../PrintLogo';
import { REFUSAL_SENTENCE } from '../adminflags';
import { GroupTable, LineChart } from './Charts';
import { DAY_CHOICES, type Days } from './interpret';
import { loadScreen, type Loaded } from './load';
import { liveSource } from './live';
import { sampleSource } from './source';
import { SCREENS, daysFor, isScreenId, pitchText, type KitView, type ScreenId, type ScreenView, type StatView } from './view';

const control = 'inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-control bg-page px-4 py-2 text-ink';

const readHash = (): ScreenId => {
  const h = typeof window === 'undefined' ? '' : window.location.hash.replace(/^#/, '');
  return isScreenId(h) ? h : 'overview';
};

function Notes({ notes, className = '', testid = 'notes' }: { notes: ReadonlyArray<{ kind: string; text: string }>; className?: string; testid?: string }) {
  if (notes.length === 0) return null;
  return (
    <ul className={`m-0 list-none space-y-1 p-0 text-sm text-ink-soft ${className}`} data-testid={testid}>
      {notes.map((n) => <li key={n.text} data-note={n.kind}>{n.text}</li>)}
    </ul>
  );
}

function Trend({ s, className = 'text-sm' }: { s: StatView; className?: string }) {
  const hasCompare = s.trend.direction !== 'unknown';
  return (
    <p className={`${className} text-ink`} data-testid="stat-trend">
      <span aria-hidden="true">{s.trend.arrow} </span>
      <span>{s.trend.words}</span>
      {hasCompare && s.trend.direction !== 'flat' && <span className="text-ink-soft"> vs the period before</span>}
    </p>
  );
}

/** The one number a screen is about: big, with its trend and the one-sentence reading. */
function Focal({ s }: { s: StatView }) {
  return (
    <section aria-labelledby={`stat-${s.id}`} className="min-w-0" data-testid="focal">
      <h2 id={`stat-${s.id}`} className="text-base text-ink-soft">{s.label}</h2>
      <p className="text-3xl text-ink" data-testid="stat-value">{s.value}</p>
      <Trend s={s} className="text-base" />
      <p className="mt-2 max-w-prose text-ink" data-testid="stat-reading">{s.reading}</p>
      <Notes notes={s.notes} className="mt-1" />
    </section>
  );
}

/** A small supporting number: label, value and trend. What it means lives behind the screen's "What this means" button. */
function Tile({ s }: { s: StatView }) {
  return (
    <li className="min-w-0 rounded-md border border-line p-3" data-testid="stat">
      <p className="text-sm text-ink-soft">{s.label}</p>
      <p className="text-xl text-ink" data-testid="stat-value">{s.value}</p>
      <Trend s={s} />
      <Notes notes={s.notes} className="mt-1" />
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

function Meanings({ items }: { items: ReadonlyArray<{ id: string; label: string; meaning: string; reading?: string }> }) {
  return (
    <dl className="m-0 grid gap-x-8 gap-y-3 sm:grid-cols-2">
      {items.map((i) => (
        <div key={i.id} className="min-w-0">
          <dt className="font-medium">{i.label}</dt>
          <dd className="m-0 text-ink-soft">{i.meaning}</dd>
          {i.reading && <dd className="m-0 text-sm text-ink-soft">{i.reading}</dd>}
        </div>
      ))}
    </dl>
  );
}

function ScreenBody({ view, flagsHref }: { view: ScreenView; flagsHref: string }) {
  const all = [view.focal, ...view.supporting];
  return (
    <>
      <p className="max-w-prose text-ink-soft">{view.intro}</p>
      <div className="mt-6"><Focal s={view.focal} /></div>
      {view.series && view.series.points.length > 0 && (
        <div className="mt-6"><LineChart id={`chart-${view.series.id}`} label={view.series.label} noun={view.series.noun} points={view.series.points} /></div>
      )}
      {view.supporting.length > 0 && (
        <ul className="m-0 mt-6 grid list-none grid-cols-2 items-start gap-3 p-0 sm:grid-cols-3 lg:grid-cols-4">{view.supporting.map((s) => <Tile key={s.id} s={s} />)}</ul>
      )}
      <div className="mt-6" key={view.id}>
        <Disclosure label="What this means">
          <Meanings items={all.map((s) => ({ id: s.id, label: s.label, meaning: s.meaning, reading: s.id === view.focal.id ? undefined : s.reading }))} />
        </Disclosure>
      </div>
      {view.id === 'messages' && (
        <p className="mt-6">
          <a href={flagsHref} className={`${control} underline underline-offset-4`} data-testid="open-flags">review the reports</a>
        </p>
      )}
      {view.tables.length > 0 && <div className="mt-8 grid gap-x-8 gap-y-8 lg:grid-cols-2">{view.tables.map((t) => <GroupTable key={t.id} view={t} />)}</div>}
      <Notes notes={view.notes} className="mt-8" testid="screen-notes" />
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
      <p className="max-w-prose text-ink-soft print:text-black" data-testid="kit-range">last {kit.days} days · {kit.range}. Totals only: no personal data.</p>
      <section aria-labelledby="kit-pitch" className="mt-6 max-w-3xl print:hidden">
        <h2 id="kit-pitch" className="text-lg text-ink">Pitch, ready to paste</h2>
        <p className="mt-2 rounded-md border border-line bg-surface p-4 text-ink" data-testid="pitch-text">{text}</p>
        <div className="mt-3 flex flex-wrap gap-3">
          <button type="button" className={control} onClick={copy} data-testid="copy-pitch">copy as text</button>
          <button type="button" className={control} onClick={() => window.print()} data-testid="print-kit">print the media kit</button>
        </div>
        <p role="status" className="mt-2 min-h-6 text-sm text-ink-soft">
          {copied === 'done' ? 'Copied. Paste it into your email.' : copied === 'blocked' ? 'Copying was blocked here. Select the paragraph above and copy it.' : ''}
        </p>
      </section>
      <h2 className="mt-6 text-lg text-ink print:hidden">The numbers</h2>
      <dl className="m-0 mt-2 grid grid-cols-2 items-start gap-3 sm:grid-cols-3 lg:grid-cols-4 print:mt-3 print:grid-cols-4 print:gap-2">
        {kit.rows.map((r) => (
          <div key={r.id} className="min-w-0 rounded-md border border-line p-3 print:border-0 print:border-b print:p-0 print:pb-1" data-testid="kit-row">
            <dt className="text-sm text-ink-soft print:text-black">{r.label}</dt>
            <dd className="m-0 text-xl text-ink print:text-base" data-testid="kit-value">{r.value}</dd>
            {!r.withheld && <dd className="m-0 text-sm text-ink"><span aria-hidden="true">{r.arrow} </span>{r.trendWords}</dd>}
            {r.estimated && <dd className="m-0 text-sm text-ink-soft">estimated</dd>}
          </div>
        ))}
      </dl>
      <div className="mt-6 print:hidden" data-testid="kit-meanings">
        <Disclosure label="What this means">
          <Meanings items={kit.rows.map((r) => ({ id: r.id, label: r.label, meaning: r.meaning }))} />
          <h2 className="mt-4 text-lg text-ink">What each word means</h2>
          <dl className="m-0 mt-2 space-y-2">
            {kit.definitions.map((d) => <div key={d.term}><dt className="font-medium">{d.term}</dt><dd className="m-0 text-ink-soft">{d.text}</dd></div>)}
          </dl>
        </Disclosure>
      </div>
      <div className="mt-8 grid gap-x-8 gap-y-8 lg:grid-cols-2 print:mt-3 print:grid-cols-4 print:gap-3 print:text-sm">
        {kit.tables.map((t) => <GroupTable key={t.id} view={t} />)}
      </div>
      <section aria-labelledby="kit-inventory" className="mt-8 print:mt-3">
        <h2 id="kit-inventory" className="text-lg text-ink">Available to sponsors</h2>
        {kit.inventory.length === 0 ? (
          <p className="mt-2 text-ink-soft">No page-view numbers yet.</p>
        ) : (
          <ul className="m-0 mt-2 grid list-none gap-x-8 gap-y-2 p-0 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-4 print:gap-2">
            {kit.inventory.map((i) => (
              <li key={i.key} className="border-b border-line pb-2" data-testid="kit-inventory">{i.label}: {i.perDay} page views a day <span className="text-ink-soft print:hidden">({i.total} in the period)</span></li>
            ))}
            {kit.gameLine && <li className="border-b border-line pb-2">{kit.gameLine.label}: {kit.gameLine.value} <span className="text-ink-soft">(estimated)</span></li>}
          </ul>
        )}
        <p className="mt-1 text-sm text-ink-soft print:hidden">Page views per day on the pages where a sponsor line could sit.</p>
      </section>
      <Notes notes={kit.notes} className="mt-6 print:mt-2 print:text-xs print:text-black" testid="screen-notes" />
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

  if (loaded?.kind === 'refused') return <h1 className="text-xl text-ink">{REFUSAL_SENTENCE}</h1>;
  if (!admitted) {
    return loaded?.kind === 'failed' ? (
      <div className="text-ink">
        <h1 className="text-xl">the numbers could not be loaded.</h1>
        <button type="button" className={`${control} mt-4`} onClick={() => setAttempt((n) => n + 1)}>try again</button>
      </div>
    ) : <p role="status" className="text-ink-soft">loading…</p>;
  }

  const current = SCREENS.find((s) => s.id === screen) ?? SCREENS[0];
  const choices = daysFor(current.id);
  const shownDays = choices.includes(days) ? days : choices[0];
  return (
    <div className="text-ink">
      {source.sample && (
        <p className="mb-3 text-sm text-ink-soft print:hidden" data-testid="sample-banner">
          <strong className="text-ink">SAMPLE</strong> · internal preview with made-up numbers. Nothing here is real.
        </p>
      )}
      <nav aria-label="CRM sections" className="print:hidden" data-testid="crm-nav">
        <ul ref={navList} className="relative -mx-1 m-0 flex list-none flex-nowrap gap-2 overflow-x-auto px-1 py-1" data-testid="crm-nav-list">
          {SCREENS.map((s) => (
            <li key={s.id} className="shrink-0">
              <a
                href={`#${s.id}`}
                aria-current={s.id === current.id ? 'page' : undefined}
                className={`inline-flex min-h-11 items-center whitespace-nowrap rounded-md border px-3 py-2 ${s.id === current.id ? 'border-ink bg-surface font-medium text-ink underline decoration-2 underline-offset-4' : 'border-line text-ink'}`}
                data-testid={`nav-${s.id}`}
              >
                {s.label}
                {s.id === 'messages' && open !== null && open > 0 && (
                  <span className="ml-2 rounded-full border border-ink px-2 text-sm" data-testid="open-badge">{open}<span className="sr-only"> reports waiting</span></span>
                )}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      {choices.length > 0 && (
        <fieldset className="mt-3 flex flex-wrap items-center gap-2 border-0 p-0 print:hidden" data-testid="period">
          <legend className="sr-only">period</legend>
          <span aria-hidden="true" className="hidden text-ink-soft sm:inline">period</span>
          {DAY_CHOICES.filter((p) => choices.includes(p)).map((p) => (
            <label key={p} className="flex min-h-11 min-w-11 cursor-pointer items-center gap-1.5 rounded-md border border-control px-2 py-2">
              <input type="radio" name="crm-period" value={p} checked={shownDays === p} onChange={() => setDays(p)} className="size-6 shrink-0 accent-ink" />
              {p} days
            </label>
          ))}
        </fieldset>
      )}
      {loaded === null && <p role="status" className="mt-8 text-ink-soft">loading…</p>}
      {loaded?.kind === 'failed' && (
        <div className="mt-8">
          <h1 className="text-xl">the numbers could not be loaded.</h1>
          <button type="button" className={`${control} mt-4`} onClick={() => setAttempt((n) => n + 1)}>try again</button>
        </div>
      )}
      {(loaded?.kind === 'screen' || loaded?.kind === 'kit') && (
        <>
          <h1 ref={heading} tabIndex={-1} className={`mt-6 text-2xl text-ink focus:outline-none print:mt-0 ${loaded.kind === 'kit' ? 'print:sr-only' : ''}`}>{loaded.kind === 'kit' ? loaded.kit.title : loaded.view.title}</h1>
          <div className="mt-1">
            {loaded.kind === 'kit' ? <SponsorKit kit={loaded.kit} sample={source.sample} /> : <ScreenBody view={loaded.view} flagsHref={source.flagsHref} />}
          </div>
        </>
      )}
    </div>
  );
}
