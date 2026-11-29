/**
 * The worksheet's sample setups and answers. They are never imported by browser code: the build writes them to
 * /learn/math/worksheet-answers.json (only where drafts may show), and WorksheetChecks fetches that file when a student
 * checks an item. They are labeled samples held for nurse review; real answers will come from a permission-checked RPC
 * (Task 2), never from this file.
 */
export interface WorksheetAnswer { setup: string; answer: string }

interface SheetItem { setup: string; answer: string }

/** Problems in order, then the bonus last, as plain setup/answer pairs. Runs at build time only. */
export function worksheetAnswerList(sheet: { problems: SheetItem[]; bonus: SheetItem }): WorksheetAnswer[] {
  return [...sheet.problems, sheet.bonus].map(({ setup, answer }) => ({ setup, answer }));
}

/** Pick one item from the fetched list; anything malformed counts as missing. */
export function pickWorksheetAnswer(list: unknown, index: number): WorksheetAnswer | undefined {
  if (!Array.isArray(list)) return undefined;
  const item: unknown = list[index];
  if (!item || typeof item !== 'object') return undefined;
  const { setup, answer } = item as Record<string, unknown>;
  return typeof setup === 'string' && typeof answer === 'string' ? { setup, answer } : undefined;
}

export const WORKSHEET_ANSWERS_URL = '/learn/math/worksheet-answers.json';
