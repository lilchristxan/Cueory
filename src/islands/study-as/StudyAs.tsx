import { useEffect, useId, useMemo, useReducer, useRef, useState, type ComponentType } from 'react';
import type { ClozeItem, McqItem, SortItem, StudyItem, TermItem } from '../../study-set/types';
import { Dialog } from '../practicequiz/Dialog';
import { CrashGuard } from '../studyset/CrashGuard';
import { ItemForm } from './ItemForm';
import { draftIn, forgetStale, keepEdit, resolveKept } from './kept';
import { modesFor, openSource, planFor, unavailableReason, viewOf, withEdits, type ModeId, type Plan, type Review, type Row, type View } from './plan';
import { addSheets, BASE_SHEETS, VIEW_SHEETS } from './sheets';
import { FAILED, type StudyAsProps } from './useStudyAs';
import type { ScreenProps } from './views/Frame';

const SCREENS: { [M in ModeId]: () => Promise<{ default: ComponentType<ScreenProps<M>> }> } = {
  cards: () => import('./views/CardsScreen'),
  learn: () => import('./views/LearnScreen'),
  quiz: () => import('./views/QuizScreen'),
  'fill-in': () => import('./views/FillInScreen'),
  organizer: () => import('./views/OrganizerScreen'),
};

/** Fetches the dialog's stylesheets, so that it opens in one step. They leave the page again until it does. */
export async function ready(): Promise<void> {
  const sheets = addSheets(BASE_SHEETS);
  try {
    await sheets.ready;
  } finally {
    sheets.remove();
  }
}

const newSetId = (): string => `set-${Array.from(crypto.getRandomValues(new Uint32Array(3)), (n) => n.toString(36)).join('-')}`;

function Rows({ title, rows }: { title: string; rows: readonly Row[] }) {
  if (rows.length === 0) return null;
  return (
    <section className="sa-part">
      <h3 className="sa-heading">{title}</h3>
      <ul className="sa-list">
        {rows.map((row) => (
          <li key={row.sourceId} className="sa-row">
            <span className="sa-label">{row.label}</span>
            <span className="sa-reason">{row.reason}{row.limit === undefined ? null : ` Limit: ${row.limit}.`}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What an item we filled in says now. */
function Preview({ item }: { item: StudyItem }) {
  if (item.kind === 'term') {
    const { front, back } = item as TermItem;
    return <><span className="sa-label">{front}</span><span>{back}</span></>;
  }
  if (item.kind === 'mcq') {
    const { stem, choices, answer } = item as McqItem;
    return (
      <>
        <span className="sa-label">{stem}</span>
        {choices.map((choice) => <span key={choice.id}>{choice.id.toUpperCase()}. {choice.text}{answer.includes(choice.id) ? <b> (correct)</b> : null}</span>)}
      </>
    );
  }
  if (item.kind === 'cloze') return <span className="sa-label">{(item as ClozeItem).text}</span>;
  const { groups, entries } = item as SortItem;
  return <>{groups.map((group) => <span key={group.id}><b>{group.name}:</b> {entries.filter((entry) => entry.group === group.id).map((entry) => entry.text).join(', ')}</span>)}</>;
}

/**
 * "Study this set as...": pick a tool, see what carries over, what we filled in and what stays behind, then study. It
 * works on a copy in memory. Nothing goes in the address, to a server or into the browser's storage.
 */
export default function StudyAs(props: StudyAsProps) {
  const { phone, returnFocus, onCrash, onRetry, onClose } = props;
  return <CrashGuard phone={phone} returnFocus={returnFocus} onCrash={onCrash} onRetry={onRetry} onClose={onClose}><Switcher {...props} /></CrashGuard>;
}

function Switcher({ source, phone, kept, returnFocus, onStudying, onClose, onFail }: StudyAsProps) {
  const [opened] = useState(() => openSource(source, newSetId(), new Date().toISOString()));
  const modes = useMemo(() => modesFor(source.tool), [source]);
  const [picked, setPicked] = useState<ModeId>(() => kept.picked ?? (modes.find((mode) => planFor(opened, mode.id).set.items.length > 0) ?? modes[0]!).id);
  const plan: Plan = useMemo(() => planFor(opened, picked), [opened, picked]);
  // `kept` belongs to the builder and outlives this dialog, so a change to it asks for a new drawing itself.
  const [version, changed] = useReducer((n: number) => n + 1, 0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const { edits, lost, unfit } = useMemo(() => resolveKept(plan, kept), [plan, kept, version]);
  const open = draftIn(plan, kept);
  const draft = open?.now;
  const editing = open && draft ? open.row.item.id : null;
  const [held, hold] = useReducer((n: number) => n + 1, 0);
  /** The form just opened by its Edit button, which is the one that takes focus. */
  const justOpened = useRef<string | null>(null);
  const [styled, setStyled] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [screen, setScreen] = useState<{ Screen: ComponentType<ScreenProps<ModeId>>; view: View } | null>(null);
  const sheets = useRef<Array<() => void>>([]);
  const alive = useRef(true);

  const style = (hrefs: readonly string[]): Promise<void> => {
    const added = addSheets(hrefs);
    sheets.current.push(added.remove);
    return added.ready;
  };

  useEffect(() => {
    alive.current = true;
    style(BASE_SHEETS).then(() => { if (alive.current) setStyled(true); }, () => { if (alive.current) onFail(); });
    return () => {
      alive.current = false;
      sheets.current.splice(0).forEach((remove) => remove());
    };
    // Once, when the switcher opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The plans the student has seen, with their note about changes that no longer fit. It is said once.
  const seen = useRef(new Map<ModeId, Plan>());
  useEffect(() => {
    if (styled) seen.current.set(picked, plan);
  }, [styled, picked, plan]);
  useEffect(() => {
    const told = seen.current;
    return () => told.forEach((each) => forgetStale(each, kept));
  }, [kept]);

  const reasonId = useId();
  const usable = plan.set.items.length > 0;
  const whyDisabled = unavailableReason(plan);
  const start = async () => {
    if (!usable || busy) return;
    if (editing !== null) return hold();
    setBusy(true);
    setError('');
    try {
      const [{ default: Screen }] = await Promise.all([SCREENS[picked](), style(VIEW_SHEETS[picked])]);
      if (!alive.current) return;
      onStudying();
      setScreen({ Screen: Screen as ComponentType<ScreenProps<ModeId>>, view: viewOf(withEdits(plan.set, edits), picked) });
    } catch {
      if (alive.current) setError(FAILED);
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  if (screen) return <screen.Screen view={screen.view} phone={phone} onExit={onClose} />;
  if (!styled) return null;

  const { mode, converted, defaulted, refused, tooLong, review, notes, total } = plan;
  const stay = (count: number) => (count === 1 ? 'stays in your set' : 'stay in your set');
  const startEdit = (row: Review) => {
    if (editing !== null) return hold();
    justOpened.current = row.item.id;
    kept.drafts.set(picked, { source: row.source, was: row.item, now: edits.get(row.item.id) ?? row.item });
    changed();
  };
  const finishEdit = (id: string) => {
    kept.drafts.delete(picked);
    justOpened.current = null;
    changed();
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-sa-edit="${CSS.escape(id)}"]`)?.focus());
  };

  return (
    <div className="pq-app sa-host" data-phone={phone ? '' : undefined}>
      <Dialog
        title="Study this set as"
        returnFocus={returnFocus}
        onClose={onClose}
        onEscape={() => (editing === null ? onClose() : finishEdit(editing))}
        initialFocus="input:checked"
        footer={
          <>
            {whyDisabled ? <p id={reasonId} className="sa-foot-reason" role="status" data-testid="study-as-unavailable">{whyDisabled}</p> : null}
            <button type="button" className="pq-button pq-button-quiet" onClick={onClose}>Cancel</button>
            <button type="button" className="pq-button pq-button-primary" aria-disabled={!usable || busy || undefined} aria-describedby={whyDisabled ? reasonId : undefined} onClick={() => void start()}>Study</button>
          </>
        }
      >
        <div className="sa-body" data-testid="study-as">
          <div className="pq-options" role="radiogroup" aria-label="Study as">
            {modes.map(({ id, label }) => (
              <label key={id} className="pq-option sa-option" data-kind="dot" data-picked={id === picked ? '' : undefined}>
                <input className="pq-option-input" type="radio" name="study-as" checked={id === picked} onChange={() => { setPicked(id); kept.picked = id; justOpened.current = null; setError(''); }} />
                <span className="pq-mark" aria-hidden="true"><span className="pq-dot" /></span>
                <span className="pq-option-text">{label}</span>
              </label>
            ))}
          </div>
          {error ? <p className="pq-error" role="alert">{error}</p> : null}
          <div role="status">
            <p className="sa-summary" data-testid="study-as-summary">
              {converted.length + defaulted.length} of {total} ready for {mode.label}
            </p>
            {lost ? <p className="sa-note">{lost} earlier {lost === 1 ? 'change was' : 'changes were'} left out because the set changed.</p> : null}
            {unfit ? <p className="sa-note">{unfit} earlier {unfit === 1 ? 'change' : 'changes'} cannot be used in {mode.label}.</p> : null}
          </div>
          <Rows title={`${refused.length} cannot become ${refused.length === 1 || mode.kind === 'sort' ? `${/^[aeiou]/.test(mode.one) ? 'an' : 'a'} ${mode.one}` : mode.many} and ${stay(refused.length)}`} rows={refused} />
          <Rows title={`${tooLong.length} ${tooLong.length === 1 ? 'is' : 'are'} too long and ${stay(tooLong.length)}`} rows={tooLong} />
          {review.length ? (
            <section className="sa-part">
              <h3 className="sa-heading">{review.length === defaulted.length ? `We filled in ${review.length}.` : `We made ${review.length} ${review.length === 1 ? mode.one : mode.many} from ${defaulted.length}.`} Review {review.length === 1 ? 'it' : 'them'}.</h3>
              <ul className="sa-list">
                {review.map((row) => {
                  const { item, reason } = row;
                  const now = edits.get(item.id) ?? item;
                  return (
                    <li key={item.id} className="sa-row">
                      {editing === item.id ? (
                        <ItemForm
                          draft={draft!}
                          mode={picked}
                          held={held}
                          focusOnOpen={justOpened.current === item.id}
                          onDraft={(next) => {
                            kept.drafts.set(picked, { source: row.source, was: item, now: next });
                            changed();
                          }}
                          onCancel={() => finishEdit(item.id)}
                          onDone={(next) => {
                            keepEdit(kept, row, next);
                            finishEdit(item.id);
                          }}
                        />
                      ) : (
                        <>
                          <Preview item={now} />
                          <span className="sa-reason">{reason}</span>
                          <button type="button" className="pq-button pq-button-quiet pq-button-compact sa-edit" data-sa-edit={item.id} onClick={() => startEdit(row)}>
                            Edit<span className="sr-only"> what we filled in</span>
                          </button>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
          {notes.map((note) => <p key={note} className="sa-note">{note}</p>)}
          <Rows title={`${converted.length} ${converted.length === 1 ? 'carries' : 'carry'} over`} rows={converted.map((row) => ({ ...row, reason: '' }))} />
        </div>
      </Dialog>
    </div>
  );
}
