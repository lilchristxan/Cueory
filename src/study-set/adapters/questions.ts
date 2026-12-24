/**
 * The labeled sample questions in content/questions to and from a study set (docs/proposals/one-study-app.md, plan P4d).
 * A question is an `mcq` item, and `sata` (select all that apply) is `multiple`, even with one correct choice.
 *
 * Samples only, in both directions. A real question's key and explanations never go in a file (section 3.8), so anything
 * that is not marked as a sample is refused instead of converted.
 */
import type { ChoiceId, SampleItem } from '../../islands/questions';
import type { McqItem, StudyItem, StudySet } from '../types';

/** A questions file, as the `questions` collection in src/content.config.ts reads it. */
export interface QuestionFile {
  id: string;
  lesson: string;
  status: 'sample';
  items: SampleItem[];
}

const PLAYER_CHOICES: readonly string[] = ['a', 'b', 'c', 'd', 'e'] satisfies ChoiceId[];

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
  /** Ids of the items the questions player cannot use: another kind, not a sample, or more choices than a to e. */
  skipped: string[];
  /** Ids of questions with one overall explanation, which the player has no place for. It stays in the set. */
  overallNotes: string[];
}

/** The questions the sample player can use. A set that is not a sample gives none. */
export function setToSampleQuestions(set: StudySet): SampleQuestions {
  const usable = (item: StudyItem): item is McqItem =>
    set.sample && isMcq(item) && item.status === 'sample' && item.choices.every((choice) => PLAYER_CHOICES.includes(choice.id));
  const found = set.items.filter(usable);
  return {
    items: found.map((item) => ({
      id: item.id, status: 'sample', type: item.answerType === 'multiple' ? 'sata' : 'single', stem: item.stem,
      choices: item.choices.map(({ id, text }) => ({ id: id as ChoiceId, text })), key: [...item.answer] as ChoiceId[],
      // The player refuses an empty explanation; a set may hold one.
      rationales: Object.fromEntries(Object.entries(item.choiceRationales).filter(([, text]) => text.trim() !== '')),
    })),
    skipped: set.items.filter((item) => !usable(item)).map((item) => item.id),
    overallNotes: found.filter((item) => item.rationale.trim() !== '').map((item) => item.id),
  };
}

/** The questions file a set was made from, with its present questions and what the file leaves out. Null when it did not come from one. */
export function setToQuestionFile(set: StudySet): { file: QuestionFile; skipped: string[]; overallNotes: string[] } | null {
  const saved = set.ext?.questionFile;
  if (!set.sample || !record(saved) || typeof saved.id !== 'string' || typeof saved.lesson !== 'string') return null;
  const { items, ...leftOut } = setToSampleQuestions(set);
  return { file: { id: saved.id, lesson: saved.lesson, status: 'sample', items }, ...leftOut };
}
