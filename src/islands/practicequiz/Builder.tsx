import { useEffect, useId, useLayoutEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type PointerEvent } from 'react';
import { Icon } from './icons';
import { blankChoice, blankQuestion, letter, LIMITS, moveItem, type Problem, type Question, type Quiz } from './quiz';

export type FocusField = 'text' | 'choices' | 'correct' | 'question';
export interface FocusRequest {
  questionId: string;
  field: FocusField;
}

interface BuilderProps {
  quiz: Quiz;
  onQuiz: (update: (quiz: Quiz) => Quiz) => void;
  onAnnounce: (message: string) => void;
  onImport: () => void;
  importRef: React.RefObject<HTMLButtonElement | null>;
  problem: Problem | null;
  focusRequest: FocusRequest | null;
  onFocused: () => void;
}

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

/** A pointer drag of one question card: which card, which pointer, its last height on screen, and whether a swap waits to render. */
interface DragState {
  id: string;
  pointerId: number;
  y: number;
  pending: boolean;
  stop: () => void;
}

/**
 * Focuses `target` on the next frame, after the render that adds or moves it, unless the student has gone to another
 * control by then: a late frame (a slow phone) must never pull focus, and the keys being typed, away from them. A newer
 * request replaces one still waiting, so two quick taps on Add choice end in the last box.
 */
let waitingFocus = 0;
function focusNext(target: () => HTMLElement | null | undefined) {
  const from = document.activeElement;
  cancelAnimationFrame(waitingFocus);
  waitingFocus = requestAnimationFrame(() => {
    const active = document.activeElement;
    if (active && active !== from && active !== document.body) return;
    target()?.focus();
  });
}

/** The builder screen body: the title, the questions and the dashed Add question button. */
export function Builder({ quiz, onQuiz, onAnnounce, onImport, importRef, problem, focusRequest, onFocused }: BuilderProps) {
  const titleId = useId();
  const root = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const drag = useRef<DragState | null>(null);

  const update = (id: string, change: (question: Question) => Question) =>
    onQuiz((current) => ({ ...current, questions: current.questions.map((question) => (question.id === id ? change(question) : question)) }));

  const move = (from: number, to: number) => {
    if (to < 0 || to >= quiz.questions.length || from === to) return;
    // Reordering moves card nodes in the page, and a moved node loses focus. Put focus back on the control that had it
    // (Move up or down, the handle, or the field used with Alt + arrow), which is the same node, now in its new place.
    const had = document.activeElement instanceof HTMLElement && root.current?.contains(document.activeElement) ? document.activeElement : null;
    onQuiz((current) => ({ ...current, questions: moveItem(current.questions, from, to) }));
    onAnnounce(`Question moved to position ${to + 1} of ${quiz.questions.length}.`);
    if (had) focusNext(() => (had.isConnected && document.activeElement !== had ? had : null));
  };

  const remove = (index: number) => {
    const target = quiz.questions[index + 1] ?? quiz.questions[index - 1];
    onQuiz((current) => {
      const left = current.questions.filter((_, i) => i !== index);
      return { ...current, questions: left.length > 0 ? left : [blankQuestion()] };
    });
    onAnnounce(`Question ${index + 1} deleted.`);
    if (target) focusNext(() => root.current?.querySelector<HTMLElement>(`[data-qid="${target.id}"] textarea`));
    else focusNext(() => root.current?.querySelector<HTMLElement>('[data-qid] textarea'));
  };

  const addQuestion = () => {
    const made = blankQuestion();
    onQuiz((current) => ({ ...current, questions: [...current.questions, made] }));
    focusNext(() => root.current?.querySelector<HTMLElement>(`[data-qid="${made.id}"] textarea`));
  };

  // The document listeners below outlive a render, so they read the newest quiz and move through these refs. A swap sets
  // `pending` until it has rendered, so the next pointer move is judged against the order that is on screen.
  const latest = useRef({ quiz, move });
  useLayoutEffect(() => {
    latest.current = { quiz, move };
    if (drag.current) drag.current.pending = false;
  });
  useEffect(() => () => drag.current?.stop(), []);

  // A pointer drag over another question's card swaps their places; the keyboard route is the arrows on the handle. The
  // drag is followed on the document, not on the handle: a swap can move the handle's node, which drops its pointer
  // capture, and the drag must still run across several cards and always end on release.
  const startDrag = (event: PointerEvent<HTMLButtonElement>, id: string) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    drag.current?.stop();
    const pointerId = event.pointerId;
    const onMove = (moved: globalThis.PointerEvent) => {
      const state = drag.current;
      if (!state || moved.pointerId !== pointerId) return;
      const down = moved.clientY > state.y;
      const up = moved.clientY < state.y;
      state.y = moved.clientY;
      if (state.pending) return;
      const questions = latest.current.quiz.questions;
      const from = questions.findIndex((question) => question.id === state.id);
      const under = document
        .elementsFromPoint(moved.clientX, moved.clientY)
        .map((el) => el.closest<HTMLElement>('[data-qid]'))
        .find((card) => card && root.current?.contains(card));
      const to = questions.findIndex((question) => question.id === under?.dataset.qid);
      // Only swap toward the way the pointer is going, so a taller card sliding under a still pointer cannot swap back.
      if (from < 0 || to < 0 || to === from || (to > from && !down) || (to < from && !up)) return;
      state.pending = true;
      latest.current.move(from, to);
    };
    const onEnd = (ended: globalThis.PointerEvent) => {
      if (ended.pointerId === pointerId) stop();
    };
    const stop = () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onEnd);
      document.removeEventListener('pointercancel', onEnd);
      window.removeEventListener('blur', stop);
      if (drag.current?.pointerId === pointerId) drag.current = null;
      setDragging(null);
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onEnd);
    document.addEventListener('pointercancel', onEnd);
    window.addEventListener('blur', stop);
    drag.current = { id, pointerId, y: event.clientY, pending: false, stop };
    // Capture keeps the release coming even outside the window; if a swap moves the handle and drops it, the document
    // listeners still see every move and the release.
    try {
      event.currentTarget.setPointerCapture(pointerId);
    } catch {
      // A pointer that is already gone cannot be captured; the document listeners cover it.
    }
    setDragging(id);
  };

  useEffect(() => {
    if (!focusRequest) return;
    const card = root.current?.querySelector<HTMLElement>(`[data-qid="${focusRequest.questionId}"]`);
    const target =
      focusRequest.field === 'choices'
        ? card?.querySelector<HTMLElement>('.pq-choice input')
        : focusRequest.field === 'correct'
          ? card?.querySelector<HTMLElement>('.pq-choice [role="checkbox"]')
          : card?.querySelector<HTMLElement>('textarea');
    target?.focus();
    onFocused();
  }, [focusRequest, onFocused]);

  return (
    <div ref={root} className="pq-builder">
      <div className="pq-title-row">
        <div className="pq-field pq-field-grow">
          <label htmlFor={titleId} className="pq-label">Title</label>
          <input id={titleId} className="pq-input pq-input-title" value={quiz.title} maxLength={LIMITS.title} onChange={(event) => onQuiz((current) => ({ ...current, title: event.target.value }))} />
        </div>
        <button ref={importRef} type="button" className="pq-button pq-button-quiet pq-button-field" onClick={onImport}>
          <Icon name="import" />
          Import
        </button>
      </div>

      <ol className="pq-questions">
        {quiz.questions.map((question, index) => (
          <QuestionCard
            key={question.id}
            question={question}
            index={index}
            total={quiz.questions.length}
            problem={problem && problem.question === index ? problem : null}
            dragging={dragging === question.id}
            onChange={(change) => update(question.id, change)}
            onMove={(to) => move(index, to)}
            onRemove={() => remove(index)}
            onDragStart={(event) => startDrag(event, question.id)}
            onAnnounce={onAnnounce}
          />
        ))}
      </ol>

      <button type="button" className="pq-add-question" aria-disabled={quiz.questions.length >= LIMITS.questions || undefined} onClick={() => quiz.questions.length < LIMITS.questions && addQuestion()}>
        <Icon name="plus" />
        Add question
      </button>
    </div>
  );
}

interface CardProps {
  question: Question;
  index: number;
  total: number;
  problem: Problem | null;
  dragging: boolean;
  onChange: (change: (question: Question) => Question) => void;
  onMove: (to: number) => void;
  onRemove: () => void;
  onDragStart: (event: PointerEvent<HTMLButtonElement>) => void;
  onAnnounce: (message: string) => void;
}

function QuestionCard({ question, index, total, problem, dragging, onChange, onMove, onRemove, onDragStart, onAnnounce }: CardProps) {
  const base = useId();
  const choicesLabel = `${base}-choices`;
  const file = useRef<HTMLInputElement>(null);
  const imageButton = useRef<HTMLButtonElement>(null);
  const [imageError, setImageError] = useState('');
  // A moving picture keeps only its first frame, and the student is told so.
  const [imageNote, setImageNote] = useState('');
  const atTop = index === 0;
  const atBottom = index === total - 1;
  const canAddChoice = question.choices.length < LIMITS.choices;
  const canRemoveChoice = question.choices.length > LIMITS.minChoices;

  const setChoice = (id: string, change: Partial<{ text: string; correct: boolean }>) =>
    onChange((current) => ({ ...current, choices: current.choices.map((choice) => (choice.id === id ? { ...choice, ...change } : choice)) }));

  const addChoice = () => {
    if (!canAddChoice) return;
    const made = blankChoice();
    onChange((current) => ({ ...current, choices: [...current.choices, made] }));
    focusNext(() => document.getElementById(`${base}-${made.id}`));
  };

  const onHandleKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    // With Alt the card's own shortcut (onCardKey) moves it. Moving it here too would put it straight back.
    if (event.altKey) return;
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      onMove(index - 1);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      onMove(index + 1);
    }
  };

  const onCardKey = (event: KeyboardEvent<HTMLLIElement>) => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    const to = event.key === 'ArrowUp' ? index - 1 : index + 1;
    onMove(to);
  };

  const pickImage = async (event: ChangeEvent<HTMLInputElement>) => {
    const picked = event.target.files?.[0];
    event.target.value = '';
    if (!picked) return;
    setImageNote('');
    try {
      const { embedPicture } = await import('../../study-set/embed-picture');
      const result = await embedPicture(picked, { id: `img-${question.id}`, alt: '' });
      if (!result.ok) {
        setImageError(result.problem === 'type' ? 'Use a PNG, JPEG, WebP or GIF picture.' : result.message);
        return;
      }
      setImageError('');
      setImageNote(result.note ?? '');
      onChange((current) => ({
        ...current,
        image: result.asset.path,
        imageWidth: result.asset.width,
        imageHeight: result.asset.height,
        asset: result.asset,
      }));
    } catch {
      setImageError('That picture could not be read.');
    }
  };

  return (
    <li className="pq-card" data-qid={question.id} data-dragging={dragging ? '' : undefined} onKeyDown={onCardKey}>
      <div className="pq-card-head">
        <span className="pq-card-number" aria-hidden="true">{index + 1}</span>
        <span className="sr-only">Question {index + 1}</span>
        <span className="pq-spacer" />
        <button type="button" className="pq-icon-button" aria-label="Move up" aria-disabled={atTop || undefined} onClick={() => !atTop && onMove(index - 1)}><Icon name="up" /></button>
        <button type="button" className="pq-icon-button" aria-label="Move down" aria-disabled={atBottom || undefined} onClick={() => !atBottom && onMove(index + 1)}><Icon name="down" /></button>
        <button
          type="button"
          className="pq-icon-button pq-handle"
          aria-label="Drag to reorder"
          onKeyDown={onHandleKey}
          onPointerDown={onDragStart}
        >
          <Icon name="grip" />
        </button>
        <button type="button" className="pq-icon-button" aria-label="Delete question" onClick={onRemove}><Icon name="trash" /></button>
      </div>

      <div className="pq-card-body">
        <div className="pq-area-question">
          <label htmlFor={`${base}-q`} className="pq-label">Question</label>
          <div className="pq-with-action">
            <textarea id={`${base}-q`} className="pq-input pq-textarea pq-textarea-q" value={question.text} maxLength={LIMITS.question} aria-invalid={problem?.field === 'text' || undefined} onChange={(event) => onChange((current) => ({ ...current, text: event.target.value }))} />
            <button ref={imageButton} type="button" className="pq-icon-button pq-corner" aria-label={question.image ? 'Change image for question' : 'Add image to question'} onClick={() => file.current?.click()}><Icon name="image" /></button>
            <input ref={file} type="file" className="pq-file" accept={IMAGE_TYPES.join(',')} tabIndex={-1} aria-label={`Image file for question ${index + 1}`} onChange={pickImage} />
          </div>
          {question.image ? (
            <div className="pq-picture">
              <img className="pq-picture-img" src={question.image} width={question.imageWidth ?? 1} height={question.imageHeight ?? 1} loading="lazy" decoding="async" alt={`Image for question ${index + 1}`} />
              <button type="button" className="pq-button pq-button-quiet pq-button-small" onClick={() => {
                  onChange((current) => ({ ...current, image: '', imageWidth: undefined, imageHeight: undefined, asset: undefined }));
                  setImageNote('');
                  // The Remove image button goes with the picture; the image button stays, so focus waits there.
                  imageButton.current?.focus();
                }}
              >
                <Icon name="close" size={18} />
                Remove image
              </button>
            </div>
          ) : null}
          {imageError ? <p className="pq-error" role="alert">{imageError}</p> : null}
          {imageNote ? <p className="pq-error" role="status">{imageNote}</p> : null}
        </div>

        <div className="pq-area-choices">
          <div id={choicesLabel} className="pq-label">Answer choices</div>
          <div role="group" aria-labelledby={choicesLabel} className="pq-choices">
            {question.choices.map((choice, c) => (
              <div className="pq-choice" key={choice.id}>
                <button type="button" role="checkbox" aria-checked={choice.correct} aria-label={`Mark choice ${letter(c)} as correct`} className="pq-tick" onClick={() => setChoice(choice.id, { correct: !choice.correct })}>
                  <span className="pq-box" data-on={choice.correct ? '' : undefined}>{choice.correct ? <Icon name="check" size={16} /> : null}</span>
                </button>
                <div className="pq-choice-field">
                  <span className="pq-choice-letter" aria-hidden="true">{letter(c)}</span>
                  <input
                    id={`${base}-${choice.id}`}
                    className="pq-input pq-input-choice"
                    data-correct={choice.correct ? '' : undefined}
                    aria-label={`Choice ${letter(c)}`}
                    value={choice.text}
                    maxLength={LIMITS.choice}
                    aria-invalid={(problem?.field === 'choices' && choice.text.trim() === '') || undefined}
                    onChange={(event) => setChoice(choice.id, { text: event.target.value })}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && c === question.choices.length - 1 && canAddChoice) {
                        event.preventDefault();
                        addChoice();
                      }
                    }}
                  />
                  {choice.correct ? (
                    <span className="pq-correct-tag"><Icon name="check" size={16} />Correct</span>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="pq-icon-button"
                  aria-label={`Remove choice ${letter(c)}`}
                  aria-disabled={!canRemoveChoice || undefined}
                  onClick={() => {
                    if (!canRemoveChoice) return;
                    const neighbour = question.choices[c + 1] ?? question.choices[c - 1];
                    onChange((current) => ({ ...current, choices: current.choices.filter((item) => item.id !== choice.id) }));
                    onAnnounce(`Choice ${letter(c)} removed.`);
                    focusNext(() => (neighbour ? document.getElementById(`${base}-${neighbour.id}`) : null));
                  }}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>
            ))}
          </div>
          <div className="pq-add-choice">
            <button type="button" className="pq-button pq-button-quiet pq-button-compact" aria-disabled={!canAddChoice || undefined} onClick={addChoice}>
              <Icon name="plus" />
              Add choice
            </button>
          </div>
        </div>

        <div className="pq-area-explanation">
          <label htmlFor={`${base}-e`} className="pq-label">Explanation</label>
          <textarea id={`${base}-e`} className="pq-input pq-textarea" value={question.explanation} maxLength={LIMITS.explanation} onChange={(event) => onChange((current) => ({ ...current, explanation: event.target.value }))} />
        </div>
      </div>
    </li>
  );
}
