/**
 * The labeled sample questions in content/questions to and from a study set (docs/proposals/one-study-app.md, plan P4d).
 * A question is an `mcq` item, and `sata` (select all that apply) is `multiple`, even with one correct choice.
 *
 * Samples only, in both directions. A real question's key and explanations never go in a file (section 3.8), so anything
 * that is not marked as a sample is refused instead of converted.
 */
import { questionContentProblems } from '../../content/question-validation';
import { sampleChecker, type ChoiceId, type SampleItem } from '../../islands/questions';
import type { McqItem, StudyItem, StudySet } from '../types';

/** A questions file, as the `questions` collection in src/content.config.ts reads it. */
export interface QuestionFile {
  id: string;
  lesson: string;
  status: 'sample';
  items: SampleItem[];
}

const PLAYER_CHOICES: readonly string[] = ['a', 'b', 'c', 'd', 'e'] satisfies ChoiceId[];
/** `sampleQuestionsFromData` in src/islands/questions.ts refuses more than this. */
const PLAYER_QUESTIONS = 100;
/** The `questions` collection's limits in src/content.config.ts, which a file must meet to build. */
const FILE = { items: 30, stem: 400, rationale: 400, id: /^[a-z0-9]+(-[a-z0-9]+)*$/ } as const;

const isMcq = (item: StudyItem): item is McqItem => item.kind === 'mcq';
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function mcqItem(item: SampleItem, now: string): McqItem {
  return {
    id: item.id, kind: 'mcq', status: 'sample', tags: [], sourceIds: [], created: now, updated: now, stem: item.stem,
    answerType: item.type === 'sata' ? 'multiple' : 'single', choices: item.choices.map(({ id, text }) => ({ id, text })),
    answer: [...item.key], rationale: '', choiceRationales: { ...item.rationales },
  };
}

/** Throws when the file or any question in it is not a sample. */
export function questionFileToSet(file: QuestionFile, now: string): StudySet {
  if (file.status !== 'sample' || file.items.some((item) => item.status !== 'sample')) {
    throw new Error('only sample questions can go in a study set file.');
  }
  return {
    format: 'cueory-study-set', version: 1, id: `set-questions-${file.id}`, title: file.id, description: '', language: 'en',
    created: now, updated: now, author: { name: '', origin: 'cueory-sample' }, sample: true,
    scope: { course: '', module: '', objectives: [] }, tags: [], sources: [], assets: [],
    items: file.items.map((item) => mcqItem(item, now)), ext: { questionFile: { id: file.id, lesson: file.lesson } },
  };
}

export interface SampleQuestions {
  items: SampleItem[];
  /**
   * Ids of the items left out: another kind, not a sample, with a picture (neither place shows one),
   * or past what the destination holds. They stay in the set.
   */
  skipped: string[];
  /** Ids of questions with one overall explanation, which a sample question has no place for. It stays in the set. */
  overallNotes: string[];
}

/** One item as a sample question, or null when the player's own checker would refuse it. */
function sampleQuestion(item: StudyItem): SampleItem | null {
  if (!isMcq(item) || item.status !== 'sample' || item.image !== undefined || !item.choices.every((choice) => PLAYER_CHOICES.includes(choice.id))) return null;
  const question: SampleItem = {
    id: item.id, status: 'sample', type: item.answerType === 'multiple' ? 'sata' : 'single', stem: item.stem,
    choices: item.choices.map(({ id, text }) => ({ id: id as ChoiceId, text })), key: [...item.answer] as ChoiceId[],
    // The player refuses an empty explanation; a set may hold one.
    rationales: Object.fromEntries(Object.entries(item.choiceRationales).filter(([, text]) => text.trim() !== '')),
  };
  try {
    sampleChecker([question]);
    return question;
  } catch {
    return null;
  }
}

/** The first `most` questions that fit, and the ids of everything else. */
function take(set: StudySet, most: number, fits: (question: SampleItem) => boolean): SampleQuestions {
  const items: SampleItem[] = [];
  const skipped: string[] = [];
  const overallNotes: string[] = [];
  for (const item of set.items) {
    const question = set.sample && items.length < most ? sampleQuestion(item) : null;
    if (!question || !fits(question)) {
      skipped.push(item.id);
      continue;
    }
    items.push(question);
    if ((item as McqItem).rationale.trim() !== '') overallNotes.push(item.id);
  }
  return { items, skipped, overallNotes };
}

/** The questions the sample player can use, up to the 100 it opens at once. A set that is not a sample gives none. */
export const setToSampleQuestions = (set: StudySet): SampleQuestions => take(set, PLAYER_QUESTIONS, () => true);

/** A questions file is stricter than the player: shorter text, and an explanation for every choice. */
const fitsFile = (question: SampleItem): boolean =>
  FILE.id.test(question.id) && question.stem.length <= FILE.stem
  && Object.values(question.rationales).every((text) => text.length <= FILE.rationale) && questionContentProblems([question]).length === 0;

/**
 * The questions file a set was made from, with its present questions and what the file leaves out. Null when it did not
 * come from one, or no question fits.
 */
export function setToQuestionFile(set: StudySet): { file: QuestionFile; skipped: string[]; overallNotes: string[] } | null {
  const saved = set.ext?.questionFile;
  if (!set.sample || !record(saved) || typeof saved.id !== 'string' || typeof saved.lesson !== 'string') return null;
  const { items, ...leftOut } = take(set, FILE.items, fitsFile);
  return items.length === 0 ? null : { file: { id: saved.id, lesson: saved.lesson, status: 'sample', items }, ...leftOut };
}
