import { useEffect, useMemo, useRef, useState } from 'react';
import PrintLogo from '../PrintLogo';
import { REFUSAL_SENTENCE } from '../adminflags';
import { GroupTable, LineChart } from './Charts';
import { PERIODS, periodLabel, type Period } from './interpret';
import type { CrmData } from './provisional';
import { sampleSource, type CrmSource } from './source';
import { SCREENS, isScreenId, kitView, pitchText, screenFor, type KitView, type ScreenId, type StatView } from './view';

const control = 'inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-control bg-page px-4 py-2 text-ink';

const readHash = (): ScreenId => {
  const h = typeof window === 'undefined' ? '' : window.location.hash.replace(/^#/, '');
  return isScreenId(h) ? h : 'overview';
};

function Trend({ s }: { s: StatView }) {
  return (
    <p className="text-sm text-ink">
      <span aria-hidden="true">{s.trend.arrow} </span>
      <span>{s.trend.words}</span>
      {s.trend.direction !== 'unknown' && s.trend.words !== 'a count, not a trend' && <span className="text-ink-soft"> vs the period before</span>}
    </p>
  );
}

function Stat({ s, focal = false, headingLevel = 3 }: { s: StatView; focal?: boolean; headingLevel?: 2 | 3 }) {
  const Heading = `h${headingLevel}` as 'h2' | 'h3';
  return (
    <section aria-labelledby={`stat-${s.id}`} className="min-w-0" data-testid={focal ? 'focal' : 'stat'}>
      <Heading id={`stat-${s.id}`} className="text-base text-ink-soft">{s.label}</Heading>
      <p className={`${focal ? 'text-3xl' : 'text-xl'} text-ink`} data-testid="stat-value">{s.value}</p>
      <Trend s={s} />
      <p className="mt-1 text-ink" data-testid="stat-reading">{s.reading}</p>
      <p className="mt-1 text-sm text-ink-soft">{s.meaning}</p>
      {s.notes.map((n) => <p key={n.text} className="mt-1 text-sm text-ink-soft" data-note={n.kind}>{n.text}</p>)}
    </section>
  );
}

function ScreenBody({ id, data }: { id: ScreenId; data: CrmData }) {
  const view = screenFor(id, data);
  if (!view) return null;
  return (
    <>
      <p className="mt-2 text-ink-soft">{view.intro}</p>
      <div className="mt-6"><Stat s={view.focal} focal headingLevel={2} /></div>
      {view.focal.series.length > 0 && (
        <div className="mt-6"><LineChart id={`chart-${view.focal.id}`} label={view.focal.label} noun={view.focal.noun} points={view.focal.series} days={data.period} /></div>
      )}
      {view.supporting.length > 0 && (
        <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {view.supporting.map((s) => <Stat key={s.id} s={s} />)}
        </div>
      )}
      {view.tables.length > 0 && (
        <div className="mt-8 grid gap-8 lg:grid-cols-2">{view.tables.map((t) => <GroupTable key={t.id} view={t} />)}</div>
      )}
    </>
  );
}

function Messages({ data, source, open }: { data: CrmData; source: CrmSource; open: number | null }) {
  return (
    <>
      <ScreenBody id="messages" data={{ ...data, messages: { ...data.messages, flagsOpen: open ?? data.messages.flagsOpen } }} />
      <p className="mt-8">
        <a href={source.flagsHref} className={`${control} underline underline-offset-4`} data-testid="open-flags">review the reports</a>
      </p>
      <p className="mt-2 text-sm text-ink-soft">Opens the reports inbox, where you can read each report and mark it handled.</p>
    </>
  );
}

function SponsorKit({ kit, text }: { kit: KitView; text: string }) {
  const [copied, setCopied] = useState<'idle' | 'done' | 'blocked'>('idle');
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
      <p className="mt-2 text-ink-soft">The numbers a sponsor, advertiser or partner asks for, each with what it means. Totals only: no personal data.</p>
      <p className="mt-1 text-ink-soft print:text-black" data-testid="kit-range">{periodLabel(kit.period)} · {kit.range}</p>
      <dl className="mt-6 grid gap-x-8 gap-y-5 sm:grid-cols-2 print:mt-3 print:grid-cols-4 print:gap-y-2">
        {kit.rows.map((r) => (
          <div key={r.id} className="min-w-0 border-b border-line pb-3" data-testid="kit-row">
            <dt className="text-base text-ink-soft print:text-sm print:text-black">{r.label}</dt>
            <dd className="m-0 text-xl text-ink print:text-lg" data-testid="kit-value">{r.value}</dd>
            <dd className="m-0 text-sm text-ink"><span aria-hidden="true">{r.arrow} </span>{r.trendWords}</dd>
            <dd className="m-0 text-sm text-ink-soft print:hidden">{r.meaning}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-8 grid gap-8 lg:grid-cols-3 print:mt-3 print:grid-cols-3 print:gap-4 print:text-sm">
        {kit.tables.map((t) => <GroupTable key={t.id} view={t} />)}
      </div>
      <section aria-labelledby="kit-inventory" className="mt-8 print:mt-3">
        <h3 id="kit-inventory" className="text-lg text-ink">Available to sponsors</h3>
        {kit.inventory.length === 0 ? (
          <p className="mt-2 text-ink-soft">Nothing is open to sponsors right now.</p>
        ) : (
          <ul className="mt-2 list-none space-y-2 p-0 print:grid print:grid-cols-3 print:gap-2 print:space-y-0">
            {kit.inventory.map((i) => (
              <li key={i.label} className="border-b border-line pb-2" data-testid="kit-inventory">
                <span className="text-ink">{i.label}: </span>
                <span className="text-ink">{i.available} {i.unit}</span>
                <span className="block text-sm text-ink-soft print:hidden">{i.note}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="kit-pitch" className="mt-8 print:mt-3 print:hidden">
        <h3 id="kit-pitch" className="text-lg text-ink">Pitch, ready to paste</h3>
        <p className="mt-2 rounded-md border border-line bg-surface p-4 text-ink" data-testid="pitch-text">{text}</p>
        <div className="mt-3 flex flex-wrap gap-3">
          <button type="button" className={control} onClick={copy} data-testid="copy-pitch">copy as text</button>
          <button type="button" className={control} onClick={() => window.print()} data-testid="print-kit">print the media kit</button>
        </div>
        <p role="status" className="mt-2 min-h-6 text-sm text-ink-soft">
          {copied === 'done' ? 'Copied. Paste it into your email.' : copied === 'blocked' ? 'Copying was blocked here. Select the paragraph above and copy it.' : ''}
        </p>
      </section>
      <div className="mt-6 print:mt-2 print:text-sm">
        {kit.notes.map((n) => <p key={n.text} className="text-sm text-ink-soft print:text-black" data-note={n.kind}>{n.text}</p>)}
      </div>
    </article>
  );
}

/**
 * The owner-only CRM (docs/crm/PLAN.md). One page with hash screens (#audience, #sponsor-kit...) so the phone's back
 * button works and printing the sponsor kit needs no second page. Nothing is drawn until the database has let the
 * visitor in; a refused visitor sees one sentence and no numbers.
 */
export default function CrmApp({ source = sampleSource }: { source?: CrmSource }) {
  const [screen, setScreen] = useState<ScreenId>('overview');
  const [period, setPeriod] = useState<Period>(30);
  const [state, setState] = useState<{ kind: 'loading' } | { kind: 'refused' } | { kind: 'failed' } | { kind: 'ok'; data: CrmData }>({ kind: 'loading' });
  const [open, setOpen] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    setScreen(readHash());
    const on = () => { moved.current = true; setScreen(readHash()); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  useEffect(() => {
    let live = true;
    setState((s) => (s.kind === 'ok' ? s : { kind: 'loading' }));
    source.load(period).then(
      (r) => { if (live) setState(r); },
      () => { if (live) setState({ kind: 'failed' }); },
    );
    return () => { live = false; };
  }, [source, period, attempt]);

  useEffect(() => {
    if (state.kind !== 'ok') return;
    let live = true;
    source.openFlags().then((r) => { if (live) setOpen(r.kind === 'ok' ? r.open : null); }, () => {});
    return () => { live = false; };
  }, [source, state.kind]);

  useEffect(() => {
    if (moved.current && state.kind === 'ok') heading.current?.focus();
  }, [screen, state.kind]);

  const data = state.kind === 'ok' ? state.data : null;
  const kit = useMemo(() => (data ? kitView(data) : null), [data]);
  const pitch = useMemo(() => (kit && data ? pitchText(kit, data) : ''), [kit, data]);

  if (state.kind === 'refused') return <h1 className="text-xl text-ink">{REFUSAL_SENTENCE}</h1>;
  if (state.kind === 'loading') return <p role="status" className="text-ink-soft">loading…</p>;
  if (state.kind === 'failed') {
    return (
      <div className="text-ink">
        <h1 className="text-xl">the numbers could not be loaded.</h1>
        <button type="button" className={`${control} mt-4`} onClick={() => setAttempt((n) => n + 1)}>try again</button>
      </div>
    );
  }

  const current = SCREENS.find((s) => s.id === screen) ?? SCREENS[0];
  return (
    <div className="text-ink">
      {state.data.sample && (
        <p className="mb-4 rounded-md border border-ink px-3 py-2 text-sm" data-testid="sample-banner">
          <strong>SAMPLE</strong> · made-up numbers for checking the layout. Nothing here is real.
        </p>
      )}
      <nav aria-label="CRM sections" className="print:hidden">
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
          {SCREENS.map((s) => (
            <li key={s.id}>
              <a
                href={`#${s.id}`}
                aria-current={s.id === current.id ? 'page' : undefined}
                className={`inline-flex min-h-11 items-center rounded-md border px-3 py-2 ${s.id === current.id ? 'border-ink bg-surface font-medium text-ink' : 'border-line text-ink'}`}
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
      <fieldset className="mt-6 print:hidden" data-testid="period">
        <legend className="font-medium">period</legend>
        <div className="mt-2 flex flex-wrap gap-3">
          {PERIODS.map((p) => (
            <label key={p} className="flex min-h-11 min-w-11 cursor-pointer items-center gap-3 rounded-md border border-control px-3 py-2">
              <input type="radio" name="crm-period" value={p} checked={period === p} onChange={() => setPeriod(p)} className="size-6 shrink-0 accent-ink" />
              {p} days
            </label>
          ))}
        </div>
      </fieldset>
      <h1 ref={heading} tabIndex={-1} className="mt-8 text-2xl text-ink focus:outline-none print:mt-0">{current.id === 'sponsor-kit' ? kit?.title : current.label}</h1>
      <div className="mt-2">
        {current.id === 'sponsor-kit' && kit ? <SponsorKit kit={kit} text={pitch} /> : current.id === 'messages' ? <Messages data={state.data} source={source} open={open} /> : <ScreenBody id={current.id} data={state.data} />}
      </div>
    </div>
  );
}
