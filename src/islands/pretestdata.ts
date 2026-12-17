/**
 * Unit pre-test: loads the published questions of every lesson in one unit and draws the pre-test set from them.
 * It reuses loadPublishedQuestions (publishedquestions.ts) per lesson, so it reads only the columns the website roles
 * are granted and never an answer. Right and wrong come only from check_answer, through the same transport the
 * questions page uses. Signed out: nothing is read (D-86). Tests: tests/unit/pretestdata.test.ts.
 */
import type { CheckItem } from './checkanswer';
import { loadPublishedQuestions, type PublishedClient } from './publishedquestions';
import type { Question } from './questions';
import type { SessionState } from './supabaseclient';
import type { AnswerTransport } from './checkanswer';
import { selectPretest, type LessonDraw, type LessonPool } from './adaptive-learning/pretest';

/** A lesson of the unit as the page knows it: lowercase id, title, question concept slug, and a page to study it. */
export interface PretestLesson { id: string; title: string; slug: string; href: string }

export type PretestView =
  | { view: 'off' }
  | { view: 'signed-out'; next: string }
  | { view: 'empty' }
  | { view: 'failed' }
  | { view: 'ready'; draws: LessonDraw[]; questions: Question[]; versions: CheckItem[]; transport: AnswerTransport };

/** How many lessons are read at once: the unit's lessons are few, and this keeps the request count polite. */
const CONCURRENCY = 3;

/** Loads each lesson's questions. A lesson with none published is simply empty; any other failure fails the whole load. */
export async function loadPretestPools(
  client: PublishedClient,
  lessons: readonly PretestLesson[],
): Promise<{ ok: true; pools: LessonPool[]; byId: Map<string, { question: Question; version: CheckItem }> } | { ok: false }> {
  const pools: LessonPool[] = new Array(lessons.length);
  const byId = new Map<string, { question: Question; version: CheckItem }>();
  let failed = false;
  let next = 0;
  const worker = async () => {
    while (!failed) {
      const index = next++;
      const lesson = lessons[index];
      if (!lesson) return;
      const loaded = await loadPublishedQuestions(client, lesson.slug);
      if (!loaded.ok) {
        if (loaded.reason === 'failed') { failed = true; return; }
        pools[index] = { lesson: lesson.id, questionIds: [] };
        continue;
      }
      pools[index] = { lesson: lesson.id, questionIds: loaded.questions.map(question => question.id) };
      loaded.questions.forEach((question, i) => {
        const version = loaded.versions[i]!;
        // The same question can never belong to two lessons; if it somehow does, the first lesson keeps it.
        if (!byId.has(question.id)) byId.set(question.id, { question, version });
      });
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, lessons.length) }, worker));
  return failed ? { ok: false } : { ok: true, pools, byId };
}

/**
 * Decides what the pre-test page shows. Accounts off: nothing is downloaded or asked. Signed out: no question is read.
 * Signed in: each lesson's questions are loaded and the set is drawn. `next` is where sign-in comes back to.
 */
export async function openPretest(
  next: string,
  lessons: readonly PretestLesson[],
  getClient: () => Promise<PublishedClient | null>,
  readSession: (client: PublishedClient) => Promise<SessionState>,
  random: () => number = Math.random,
): Promise<PretestView> {
  let client: PublishedClient | null;
  try { client = await getClient(); } catch { return { view: 'failed' }; }
  if (!client) return { view: 'off' };
  const session = await readSession(client);
  if (!session.signedIn) return { view: 'signed-out', next };
  const loaded = await loadPretestPools(client, lessons);
  if (!loaded.ok) return { view: 'failed' };
  const draws = selectPretest(loaded.pools, random);
  const picked = draws.flatMap(draw => draw.questionIds);
  if (picked.length === 0) return { view: 'empty' };
  return {
    view: 'ready', draws,
    questions: picked.map(id => loaded.byId.get(id)!.question),
    versions: picked.map(id => loaded.byId.get(id)!.version),
    // The client itself is the transport, so its rpc method keeps its receiver (questionsremote.ts).
    transport: client,
  };
}
